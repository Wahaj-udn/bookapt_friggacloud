import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import Config from '../config/index.js';
import {
  NEGOTIATION_OUTCOME_VALUES,
  NegotiationOutcome,
  formatLocalDate,
} from '../contracts/bookingRequest.js';
import { callWithRetry } from './geminiRetry.js';

/**
 * Post-call structured field & summary extraction.
 * Direct port of bookapt/extractor.py.
 */

const OUTCOME_RE = /^outcome\s*=\s*([a-z_]+)\s*$/i;
const VALID_OUTCOMES = new Set(NEGOTIATION_OUTCOME_VALUES);

function getApiKey() {
  return Config.NORMALIZER_API_KEY || Config.GEMINI_API_KEY;
}

export function fixYear(isoValue) {
  if (!isoValue) return isoValue;
  const str = String(isoValue);
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return isoValue;

  const currentYear = new Date().getFullYear();
  if (d.getFullYear() < currentYear - 1) {
    // Replace the leading 4-digit year in the ISO string while preserving local/tz formatting
    return str.replace(/^\d{4}/, String(currentYear));
  }
  return isoValue;
}

export function readOutcomeAndBody(normalizedText) {
  const lines = String(normalizedText || '')
    .split(/\r?\n/)
    .filter((ln) => ln.trim().length > 0);
  if (lines.length === 0) {
    return { outcome: NegotiationOutcome.ESCALATE_TO_HUMAN, body: '' };
  }
  const m = OUTCOME_RE.exec(lines[0].trim());
  const label = m ? m[1].toLowerCase() : '';
  const outcome = VALID_OUTCOMES.has(label) ? label : NegotiationOutcome.ESCALATE_TO_HUMAN;
  const body = m ? lines.slice(1).join('\n') : lines.join('\n');
  return { outcome, body };
}

export function buildExtractionPrompt(bodyTranscript, outcome, userName = 'Wahaj') {
  const today = formatLocalDate(new Date());
  return `You are analyzing a normalized call transcript between an AI booking
assistant (AGENT) and a business (USER), for an appointment negotiation.
The call's classified outcome is: ${outcome}
The client (person the agent was booking for) is named: ${userName}

IMPORTANT: Today's date is ${today}. Use this to resolve any date references in
the transcript (e.g. "October 31st", "this Saturday", "next week") to the
correct full ISO 8601 datetime with the right year. Do NOT use a past year.

Read the transcript below and return ONLY a single JSON object (no markdown
fences, no commentary) with exactly these fields:

{
  "confirmed_start_iso": string or null,   // ISO 8601 datetime if a specific
                                            // appointment was confirmed/accepted
                                            // by the agent, else null
  "confirmed_end_iso": string or null,     // same, end time, else null
  "held_offer_start_iso": string or null,  // ISO 8601 if the agent asked the
                                            // business to HOLD a specific time
                                            // pending client approval (outcome
                                            // pending_user_approval), else null
  "held_offer_end_iso": string or null,
  "price_mentioned": string,               // any price/cost the business stated,
                                            // verbatim-ish (e.g. "$120" or
                                            // "around 80 dollars"), or "" if none
  "business_conditions": string,           // any conditions/requirements the
                                            // business stated (e.g. "bring ID",
                                            // "arrive 15 minutes early"), or ""
  "summary": string                        // a natural, plain-paragraph summary
                                            // (3-6 sentences) of what happened on
                                            // the call, written for the end user
                                            // (the client, named ${userName}) to
                                            // read later. Use the client's name
                                            // (${userName}) naturally. Mention
                                            // the business's name/role if stated,
                                            // what was discussed, and the result.
}

Rules:
- Only fill in a date/time field if the transcript actually states or clearly
  implies a specific date and time. If only a day of week or vague time is
  given without enough info to construct an ISO datetime, leave it null and
  mention the vague detail in "summary" instead.
- Always use the year from today's date (${today.slice(0, 4)}) unless the transcript
  explicitly states a different year.
- Do not fabricate a price or condition that wasn't stated.
- "summary" must be in plain prose, no bullet points, no headers.

TRANSCRIPT:
${bodyTranscript}
`;
}

export function safeJsonParse(text) {
  let cleaned = String(text || '').trim();
  if (cleaned.startsWith('```')) {
    let lines = cleaned.split(/\r?\n/);
    if (lines.length > 0 && lines[0].startsWith('```')) lines = lines.slice(1);
    if (lines.length > 0 && lines[lines.length - 1].startsWith('```')) lines = lines.slice(0, -1);
    cleaned = lines.join('\n').trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return {};
  }
}

export async function extract(normalizedPath) {
  const normalizedText = fs.readFileSync(normalizedPath, 'utf-8');
  const { outcome, body } = readOutcomeAndBody(normalizedText);

  const apiKey = getApiKey();
  const modelName = Config.EXTRACTOR_MODEL || 'gemini-2.5-flash';
  const fallbackModel = Config.EXTRACTOR_FALLBACK_MODEL.trim();

  const defaultResult = {
    outcome,
    confirmed_start_iso: null,
    confirmed_end_iso: null,
    held_offer_start_iso: null,
    held_offer_end_iso: null,
    price_mentioned: '',
    business_conditions: '',
    summary: '',
    transcript_text: body.trim(),
  };

  if (!apiKey || !body.trim()) {
    return defaultResult;
  }

  let parsed = {};
  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = buildExtractionPrompt(body, outcome, 'Wahaj');

    const callPrimary = async () => {
      const resp = await ai.models.generateContent({ model: modelName, contents: prompt });
      return resp.text || '';
    };

    const callFallback = async () => {
      const resp = await ai.models.generateContent({ model: fallbackModel, contents: prompt });
      return resp.text || '';
    };

    const rawText = await callWithRetry(callPrimary, {
      label: `extractor/${modelName}`,
      fallbackFn: fallbackModel && fallbackModel !== modelName ? callFallback : null,
    });
    parsed = safeJsonParse(rawText);
  } catch {
    parsed = {};
  }

  if (!parsed || Object.keys(parsed).length === 0) {
    return defaultResult;
  }

  return {
    ...defaultResult,
    confirmed_start_iso: fixYear(parsed.confirmed_start_iso ?? null),
    confirmed_end_iso: fixYear(parsed.confirmed_end_iso ?? null),
    held_offer_start_iso: fixYear(parsed.held_offer_start_iso ?? null),
    held_offer_end_iso: fixYear(parsed.held_offer_end_iso ?? null),
    price_mentioned: String(parsed.price_mentioned || ''),
    business_conditions: String(parsed.business_conditions || ''),
    summary: String(parsed.summary || ''),
  };
}

export default { extract, fixYear, readOutcomeAndBody, safeJsonParse, buildExtractionPrompt };

