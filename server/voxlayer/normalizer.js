import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import Config from '../config/index.js';
import { NEGOTIATION_OUTCOME_VALUES, NegotiationOutcome } from '../contracts/bookingRequest.js';
import { callWithRetry } from './geminiRetry.js';

/**
 * Normalize noisy negotiation-call transcripts using Gemini text generation.
 * Direct port of bookapt/normalizer.py.
 */

const OUTCOME_LABELS = new Set(NEGOTIATION_OUTCOME_VALUES);
const DEFAULT_OUTCOME = NegotiationOutcome.ESCALATE_TO_HUMAN;

function getApiKey() {
  return Config.NORMALIZER_API_KEY || Config.GEMINI_API_KEY;
}

export function buildPrompt(rawTranscript) {
  return `You are a transcript normalization engine for an AI appointment-booking
assistant that calls businesses on behalf of a client.

CONTEXT:
The input is a raw conversation transcript generated from speech-to-text.
It contains timestamps, inconsistent speaker labels, and transcription noise.

The output must be a clean conversation using ONLY:
- [AGENT]: for the AI calling assistant
- [USER]: for the person at the business who answered

----------------------------------------
OUTCOME CLASSIFICATION (FIRST LINE, STRICT)
----------------------------------------

You MUST output the FIRST line exactly in this format:
outcome=<label>

Allowed labels:
- booked                 (a specific date/time was proposed by the business,
                           confirmed as fitting, and clearly accepted by the agent)
- pending_user_approval   (the agent asked the business to hold a specific time
                           and said it would call back with confirmation, without
                           accepting it outright)
- no_availability         (the business had nothing that could ever satisfy the
                           agent's constraints, and no hold was arranged)
- declined                (the business explicitly refused to schedule or
                           continue, for reasons unrelated to wrong number)
- wrong_number            (the person who answered indicated this is not the
                           right business/number)
- voicemail               (no real back-and-forth; call reached voicemail or
                           an automated system with no live person)
- escalate_to_human       (anything ambiguous, confusing, or not clearly
                           matching the above — this is also the safe default)

Decision priority if multiple seem possible:
wrong_number > voicemail > declined > booked > pending_user_approval > no_availability > escalate_to_human

If uncertain, choose: escalate_to_human

----------------------------------------
STRICT RULES
----------------------------------------

- Do NOT add new information or hallucinate missing content.
- Do NOT change the meaning of what either party said.
- Only reorganize, clean, and correct structure.
- Do NOT rewrite the business person's (USER) words/content.
- You may correct AGENT wording only for obvious transcription noise (repeated
  words, cut-off phrases) — never change what the agent actually offered,
  accepted, or asked.

----------------------------------------
CLEANING RULES
----------------------------------------

1. Remove system-level noise (e.g. "you have a trial account", "connecting you...").
2. Fix speaker labels: the AGENT proposes/confirms/asks questions; the USER
   (business side) answers, proposes times, states prices/policies. If a
   line contains both, split it correctly.
3. Split lines when multiple distinct statements or a question + answer are
   merged into one line.
4. Merge consecutive lines from the same speaker into one line.
5. Normalize spoken dates, times, and prices to a consistent written form
   for USER lines only (e.g. "next Tuesday at three" -> "next Tuesday at
   3:00 PM", "fifty bucks" -> "$50") — never invent a value that wasn't
   stated, and never touch AGENT lines this way.
6. Preserve natural conversational tone; do not summarize.

----------------------------------------
OUTPUT FORMAT (STRICT)
----------------------------------------

Return a SINGLE STRING exactly like this:

"outcome=booked
[AGENT]: ...
[USER]: ...
[AGENT]: ...
[USER]: ..."

- First line MUST be outcome=<label>
- No timestamps, no extra commentary, no JSON, no explanation.

----------------------------------------
INPUT:
${rawTranscript}
`;
}

export function sanitizeModelOutput(text) {
  let cleaned = String(text || '').trim();
  if (cleaned.startsWith('```')) {
    let lines = cleaned.split(/\r?\n/);
    if (lines.length > 0 && lines[0].startsWith('```')) lines = lines.slice(1);
    if (lines.length > 0 && lines[lines.length - 1].startsWith('```')) lines = lines.slice(0, -1);
    cleaned = lines.join('\n').trim();
  }
  return cleaned;
}

export function ensureOutcomeFirstLine(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((ln) => ln.trimEnd())
    .filter((ln) => ln.trim().length > 0);

  if (lines.length === 0) return `outcome=${DEFAULT_OUTCOME}`;

  const outcomePattern = /^outcome\s*=\s*([a-z_]+)\s*$/i;
  let outcomeLine = null;
  const remaining = [];

  for (const ln of lines) {
    const m = outcomePattern.exec(ln.trim());
    if (m && outcomeLine === null) {
      const label = m[1].toLowerCase();
      if (OUTCOME_LABELS.has(label)) {
        outcomeLine = `outcome=${label}`;
        continue;
      }
    }
    remaining.push(ln);
  }

  if (outcomeLine === null) {
    outcomeLine = `outcome=${DEFAULT_OUTCOME}`;
  }
  return [outcomeLine, ...remaining].join('\n').trim();
}

export function mergeConsecutiveSpeakerTags(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter(Boolean);

  const pattern = /^\[(AGENT|USER)\]\s*:\s*(.*)$/i;
  const merged = [];
  let currentSpeaker = null;
  let currentText = '';

  function flush() {
    if (currentSpeaker !== null) {
      merged.push(`[${currentSpeaker}]: ${currentText.trim()}`);
      currentSpeaker = null;
      currentText = '';
    }
  }

  for (const line of lines) {
    const m = pattern.exec(line);
    if (m) {
      const speaker = m[1].toUpperCase();
      const content = m[2].trim();
      if (currentSpeaker === speaker) {
        currentText = `${currentText} ${content}`.trim();
      } else {
        flush();
        currentSpeaker = speaker;
        currentText = content;
      }
      continue;
    }
    if (currentSpeaker !== null) {
      currentText = `${currentText} ${line}`.trim();
    } else {
      merged.push(line);
    }
  }
  flush();
  return merged.join('\n').trim();
}

export async function normalizeTranscript(inputFile, outputFile, model) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      'Missing normalizer API key. Set VOXLAYER_NORMALIZER_GEMINI_API_KEY or GEMINI_API_KEY.'
    );
  }

  const rawText = fs.readFileSync(inputFile, 'utf-8');
  const prompt = buildPrompt(rawText);
  const ai = new GoogleGenAI({ apiKey });
  const fallbackModel = Config.NORMALIZER_FALLBACK_MODEL.trim();

  const callPrimary = async () => {
    const resp = await ai.models.generateContent({ model, contents: prompt });
    return resp.text || '';
  };

  const callFallback = async () => {
    const resp = await ai.models.generateContent({ model: fallbackModel, contents: prompt });
    return resp.text || '';
  };

  const rawOutput = await callWithRetry(callPrimary, {
    label: `normalizer/${model}`,
    fallbackFn: fallbackModel && fallbackModel !== model ? callFallback : null,
  });

  let outputText = sanitizeModelOutput(rawOutput);
  outputText = ensureOutcomeFirstLine(outputText);
  outputText = mergeConsecutiveSpeakerTags(outputText);

  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, outputText + '\n', 'utf-8');
  return outputFile;
}

export async function normalize(inputFile) {
  const outputDir = path.resolve(
    Config.dataPath('VOXLAYER_NORMALIZED_TRANSCRIPT_DIR', 'normalized_transcript')
  );
  const model = Config.NORMALIZER_MODEL || 'gemini-2.5-flash';
  const stem = path.basename(inputFile, path.extname(inputFile));
  const outputFile = path.join(outputDir, `${stem}.normalized.txt`);
  return normalizeTranscript(inputFile, outputFile, model);
}

export default {
  normalize,
  normalizeTranscript,
  buildPrompt,
  sanitizeModelOutput,
  ensureOutcomeFirstLine,
  mergeConsecutiveSpeakerTags,
};

