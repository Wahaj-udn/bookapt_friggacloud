import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import alawmulaw from 'alawmulaw';
import { GoogleGenAI } from '@google/genai';
import Config from '../config/index.js';
import { formatLocalDate } from '../contracts/bookingRequest.js';
import SlotMatcher from './slotMatcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MISSION_PROMPT_PATH = path.join(__dirname, 'mission_prompt.md');

/**
 * Twilio Media Stream <-> Gemini Live WebSocket bridge.
 * Direct port of bookapt/bridge.py.
 */

export function parseSampleRate(mimeType, defaultRate = 24000) {
  if (!mimeType) return defaultRate;
  const match = /rate=(\d+)/.exec(mimeType);
  return match ? parseInt(match[1], 10) : defaultRate;
}

/**
 * Linear resampler for mono Int16 PCM buffers.
 */
export function resamplePcm16(pcmSamples, fromRate, toRate) {
  if (fromRate === toRate || pcmSamples.length === 0) return pcmSamples;
  const ratio = fromRate / toRate;
  const outLength = Math.floor(pcmSamples.length / ratio);
  const out = new Int16Array(outLength);

  for (let i = 0; i < outLength; i += 1) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(idx0 + 1, pcmSamples.length - 1);
    const frac = srcIdx - idx0;
    out[i] = Math.round(pcmSamples[idx0] * (1 - frac) + pcmSamples[idx1] * frac);
  }
  return out;
}

/**
 * Decode Twilio base64 8kHz mu-law -> 16kHz PCM16 Buffer (little-endian).
 */
export function twilioPayloadToPcm1616k(payloadB64) {
  const ulawBytes = new Uint8Array(Buffer.from(payloadB64, 'base64'));
  const pcm8k = alawmulaw.mulaw.decode(ulawBytes); // Int16Array
  const pcm16k = resamplePcm16(pcm8k, 8000, 16000);
  return Buffer.from(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength);
}

/**
 * Encode Gemini PCM16 Buffer (at inputRate) -> Twilio base64 8kHz mu-law string.
 */
export function pcmToTwilioPayload(pcmBuffer, inputRate = 24000) {
  const buf = Buffer.isBuffer(pcmBuffer) ? pcmBuffer : Buffer.from(pcmBuffer, 'base64');
  const sampleCount = Math.floor(buf.byteLength / 2);
  const pcmIn = new Int16Array(buf.buffer, buf.byteOffset, sampleCount);
  const pcm8k = inputRate !== 8000 ? resamplePcm16(pcmIn, inputRate, 8000) : pcmIn;
  const ulaw = alawmulaw.mulaw.encode(pcm8k);
  return Buffer.from(ulaw).toString('base64');
}

export function pcm16Rms(pcmBuffer) {
  if (!pcmBuffer || pcmBuffer.byteLength < 2) return 0;
  const sampleCount = Math.floor(pcmBuffer.byteLength / 2);
  const samples = new Int16Array(pcmBuffer.buffer, pcmBuffer.byteOffset, sampleCount);
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sumSq += samples[i] * samples[i];
  }
  return Math.round(Math.sqrt(sumSq / samples.length));
}

function fmtSlot(dtVal) {
  if (!dtVal) return '(not specified)';
  const d = dtVal instanceof Date ? dtVal : new Date(dtVal);
  if (Number.isNaN(d.getTime())) return '(not specified)';
  return d.toLocaleString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function buildMissionPrompt(booking) {
  const slotLines =
    (booking.fittingSlots || [])
      .map((s) => `  - ${s.start.toISOString()} to ${s.end.toISOString()}`)
      .join('\n') || '  (none — use the tool to check any proposed slot against the deadline)';

  const hasSlots = (booking.fittingSlots || []).length > 0;
  const slotGuidance = hasSlots
    ? 'When YOU need to suggest a time, only propose times that fall within ' +
      'the Known open calendar windows listed below. Never suggest a time ' +
      'outside those windows yourself. Still call `check_slot_fits` on that ' +
      'time and wait for fits=True before you tell the business it is confirmed.'
    : 'No pre-computed windows are available. When you suggest a time, ' +
      'ensure it falls on or before the max date and meets the duration. ' +
      'Call `check_slot_fits` and wait for fits=True before confirming it out loud.';

  const followupClause =
    booking.isFollowupCall && booking.priorOfferSummary
      ? `\n\nIMPORTANT CONTEXT FOR THIS CALL:\n${booking.priorOfferSummary}\n`
      : '';

  const preferredSlot = fmtSlot(booking.preferredSlotStart);
  const secondarySlotLine = booking.secondarySlotStart
    ? `- User's secondary/fallback date/time: ${fmtSlot(booking.secondarySlotStart)}\n`
    : '';

  const template = fs.readFileSync(MISSION_PROMPT_PATH, 'utf-8');
  return template
    .replaceAll('{user_display_name}', booking.userDisplayName || 'the client')
    .replaceAll('{business_name}', booking.businessName)
    .replaceAll('{target_type}', booking.targetType || 'business')
    .replaceAll('{followup_clause}', followupClause)
    .replaceAll('{target_type_or_appointment}', booking.targetType || 'appointment')
    .replaceAll('{required_duration_minutes}', String(booking.requiredDurationMinutes))
    .replaceAll('{max_date}', formatLocalDate(booking.maxDate))
    .replaceAll('{preferred_slot}', preferredSlot)
    .replaceAll('{secondary_slot_line}', secondarySlotLine)
    .replaceAll('{slot_lines}', slotLines)
    .replaceAll('{slot_guidance}', slotGuidance)
    .replaceAll('{special_instructions}', booking.specialInstructions || '(none — just book the appointment)');
}

function extractCustomParameters(startPayload) {
  const raw = startPayload?.customParameters;
  if (raw && !Array.isArray(raw) && typeof raw === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v != null) out[String(k)] = String(v);
    }
    return out;
  }
  if (Array.isArray(raw)) {
    const out = {};
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const name = String(item.name || '').trim();
        const value = String(item.value || '').trim();
        if (name) out[name] = value;
      }
    }
    return out;
  }
  return {};
}

export class BridgeService {
  constructor({ geminiApiKey, bookingLoader }) {
    this._ai = new GoogleGenAI({ apiKey: geminiApiKey });
    this._model = Config.GEMINI_LIVE_MODEL || 'gemini-2.0-flash-live-preview';
    this._voiceName = Config.GEMINI_VOICE_NAME.trim();
    this._conversationDir = path.resolve(
      Config.dataPath('VOXLAYER_CONVERSATION_DIR', 'conversation')
    );
    this._bookingLoader = bookingLoader;
  }

  _buildConversationFilePath(callSid) {
    const safeSid = String(callSid || 'unknown')
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, '_') || 'unknown';
    const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    fs.mkdirSync(this._conversationDir, { recursive: true });
    return path.join(this._conversationDir, `${ts}_${safeSid}.txt`);
  }

  _appendConversationLine(filePath, line) {
    fs.appendFileSync(filePath, `${line}\n`, 'utf-8');
  }

  _emitTranscript(speaker, text, state) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const ts = new Date().toISOString().slice(11, 19);
    const sidTag = state.callSid ? state.callSid.slice(0, 12) : 'unknown';
    console.info(`[${ts}] [${sidTag}] ${speaker}> ${clean}`);
    this._appendConversationLine(state.conversationFile, `${speaker}>${clean}`);
  }

  _sendTwilioClear(ws, streamSid) {
    if (!streamSid || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ event: 'clear', streamSid }));
  }

  handleWs(ws) {
    console.info('[bridge] Twilio Media Stream WebSocket connected');
    const state = {
      streamSid: '',
      callSid: '',
      bookingId: '',
      modelIsSpeaking: false,
      conversationFile: '',
      bargeInFrames: 0,
      lastClearAt: 0,
    };

    const BARGE_IN_RMS_THRESHOLD = Number(process.env.VOXLAYER_BARGE_IN_RMS || 2200);
    const BARGE_IN_MIN_FRAMES = Number(process.env.VOXLAYER_BARGE_IN_FRAMES || 4);
    const BARGE_IN_COOLDOWN_MS = 600;

    let session = null;
    let matcher = null;
    let geminiBuffer = '';
    let initialized = false;

    const cleanup = () => {
      if (geminiBuffer && state.conversationFile) {
        this._emitTranscript('agent', geminiBuffer, state);
        geminiBuffer = '';
      }
      if (session && typeof session.close === 'function') {
        try {
          session.close();
        } catch {
          // ignore
        }
      }
    };

    ws.on('message', async (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString('utf-8'));
      } catch {
        return;
      }

      const event = message.event;

      if (event === 'start' && !initialized) {
        initialized = true;
        const startPayload = message.start || {};
        state.streamSid = startPayload.streamSid || '';
        state.callSid = startPayload.callSid || '';
        const custom = extractCustomParameters(startPayload);
        state.bookingId = (custom.booking_id || '').trim();
        state.conversationFile = this._buildConversationFilePath(state.callSid);

        this._appendConversationLine(state.conversationFile, `# call_sid=${state.callSid}`);
        this._appendConversationLine(state.conversationFile, `# booking_id=${state.bookingId}`);

        try {
          const booking = await this._bookingLoader(state.bookingId);
          console.info(
            `[bridge] Call started | callSid=${state.callSid} | bookingId=${state.bookingId} | business="${booking.businessName}" | log=${state.conversationFile}`
          );
          matcher = new SlotMatcher(booking.fittingSlots, booking.maxDate, state.bookingId);

          const systemInstruction = buildMissionPrompt(booking);
          const liveConfig = {
            responseModalities: ['AUDIO'],
            systemInstruction,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: [SlotMatcher.toolSchema()] }],
            realtimeInputConfig: {
              automaticActivityDetection: {
                prefixPaddingMs: 120,
                silenceDurationMs: 450,
              },
            },
          };

          if (this._voiceName) {
            liveConfig.speechConfig = {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: this._voiceName } },
            };
          }

          session = await this._ai.live.connect({
            model: this._model,
            config: liveConfig,
            callbacks: {
              onmessage: async (response) => {
                try {
                  const toolCall = response.toolCall;
                  if (toolCall?.functionCalls?.length) {
                    const functionResponses = [];
                    for (const fc of toolCall.functionCalls) {
                      if (fc.name === 'check_slot_fits') {
                        const result = await matcher.resolveToolCall(fc.args || {});
                        console.info(
                          `[bridge] check_slot_fits(${JSON.stringify(fc.args || {})}) -> ${JSON.stringify(result)}`
                        );
                        functionResponses.push({
                          id: fc.id,
                          name: fc.name,
                          response: result,
                        });
                      }
                    }
                    if (functionResponses.length > 0) {
                      await session.sendToolResponse({ functionResponses });
                    }
                    return;
                  }

                  const content = response.serverContent;
                  if (!content) return;

                  if (content.inputTranscription?.text) {
                    this._emitTranscript('user', content.inputTranscription.text, state);
                  }
                  if (content.outputTranscription?.text) {
                    geminiBuffer += content.outputTranscription.text;
                  }

                  if (content.modelTurn?.parts) {
                    for (const part of content.modelTurn.parts) {
                      if (!part.inlineData?.data) continue;
                      const inputRate = parseSampleRate(part.inlineData.mimeType, 24000);
                      const payloadB64 = pcmToTwilioPayload(part.inlineData.data, inputRate);
                      if (state.streamSid && ws.readyState === 1) {
                        ws.send(
                          JSON.stringify({
                            event: 'media',
                            streamSid: state.streamSid,
                            media: { payload: payloadB64 },
                          })
                        );
                        state.modelIsSpeaking = true;
                      }
                    }
                  }

                  if (content.interrupted || content.turnComplete || content.generationComplete) {
                    state.modelIsSpeaking = false;
                    if (geminiBuffer) {
                      this._emitTranscript('agent', geminiBuffer, state);
                      geminiBuffer = '';
                    }
                  }
                } catch (cbErr) {
                  console.error('Gemini message handler error:', cbErr.message);
                }
              },
              onerror: (err) => {
                console.error('Gemini Live error:', err?.message || err);
              },
              onclose: () => {
                console.info(`Gemini Live session closed for callSid=${state.callSid}`);
              },
            },
          });

          console.info(`[bridge] Gemini Live session connected (model=${this._model})`);

          const kickoff = booking.isFollowupCall
            ? `The call has connected. You are calling ${booking.businessName} again as a followup. Open with ONE brief sentence reminding them you spoke before and that your client has confirmed the previously discussed time. Then STOP and wait for their response.`
            : `The call has just connected. You are speaking with ${booking.businessName}. Open with ONE brief, natural sentence — greet them and say you're calling to book a ${booking.targetType || 'appointment'} for your client. Do NOT mention duration, deadline, or any other details yet. Say your one sentence, then STOP and wait for their reply.`;

          await session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: kickoff }] }],
            turnComplete: true,
          });
        } catch (err) {
          console.error('Failed to start Gemini Live session:', err.message);
          ws.close();
        }
        return;
      }

      if (event === 'media' && session) {
        const media = message.media || {};
        if ((media.track || 'inbound') !== 'inbound') return;
        const payloadB64 = media.payload;
        if (!payloadB64) return;

        const pcm16k = twilioPayloadToPcm1616k(payloadB64);
        if (state.modelIsSpeaking) {
          const rms = pcm16Rms(pcm16k);
          const now = Date.now();
          if (rms >= BARGE_IN_RMS_THRESHOLD) {
            state.bargeInFrames += 1;
            if (
              state.bargeInFrames >= BARGE_IN_MIN_FRAMES &&
              now - state.lastClearAt >= BARGE_IN_COOLDOWN_MS
            ) {
              this._sendTwilioClear(ws, state.streamSid);
              state.modelIsSpeaking = false;
              state.bargeInFrames = 0;
              state.lastClearAt = now;
              console.info(
                `[bridge] Barge-in detected (rms=${rms}) — cleared Twilio audio (callSid=${state.callSid})`
              );
            }
          } else {
            state.bargeInFrames = 0;
          }
        } else {
          state.bargeInFrames = 0;
        }
        await session.sendRealtimeInput({
          audio: {
            data: pcm16k.toString('base64'),
            mimeType: 'audio/pcm;rate=16000',
          },
        });
        return;
      }

      if (event === 'stop') {
        cleanup();
        ws.close();
      }
    });

    ws.on('close', () => {
      cleanup();
      console.info(`Twilio stream disconnected callSid=${state.callSid || 'unknown'}`);
    });
  }
}

export function startBridgeServer({ bookingLoader }) {
  const apiKey = Config.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY environment variable.');
  }

  const service = new BridgeService({ geminiApiKey: apiKey, bookingLoader });
  const host = Config.BRIDGE_HOST;
  const port = Config.BRIDGE_PORT;
  const bridgePath = Config.BRIDGE_PATH;

  const wss = new WebSocketServer({ host, port, path: bridgePath });
  wss.on('connection', (ws, req) => {
    console.info(`[bridge] Incoming WS connection on path=${req?.url || '(unknown)'}`);
    service.handleWs(ws);
  });

  wss.on('error', (err) => {
    console.error('[bridge] WebSocketServer error:', err.message);
  });

  wss.on('listening', () => {
    console.info(`voxlayer bridge listening on ws://${host}:${port}${bridgePath}`);
  });

  return wss;
}

