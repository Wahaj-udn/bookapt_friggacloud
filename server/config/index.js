import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

// Load .env from project root if present (without overriding existing env vars)
dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function truthy(value) {
  return ['1', 'true', 'yes', 'y', 'on'].includes(String(value).trim().toLowerCase());
}

export const Config = {
  ROOT_DIR,

  // --- Server / Mongo ---
  get PORT() {
    return parseInt(process.env.PORT || process.env.VOXLAYER_PORT || '5000', 10);
  },
  get HOST() {
    return process.env.HOST || process.env.VOXLAYER_HOST || '0.0.0.0';
  },
  get MONGODB_URI() {
    return process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bookapt';
  },
  get APP_SECRET_KEY() {
    return process.env.APP_SECRET_KEY || 'dev-secret-change-in-prod';
  },
  get CLIENT_ORIGIN() {
    return process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  },

  // --- Google Calendar OAuth2 ---
  get GOOGLE_CLIENT_ID() {
    return process.env.GOOGLE_CLIENT_ID || '';
  },
  get GOOGLE_CLIENT_SECRET() {
    return process.env.GOOGLE_CLIENT_SECRET || '';
  },
  get GOOGLE_REDIRECT_URI() {
    return process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/calendar/callback';
  },
  get GOOGLE_CALENDAR_TIMEZONE() {
    return process.env.GOOGLE_CALENDAR_TIMEZONE || '';
  },
  GOOGLE_SCOPES: [
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/calendar.events',
  ],

  // --- Twilio ---
  get TWILIO_ACCOUNT_SID() {
    return process.env.TWILIO_ACCOUNT_SID || process.env.VOXLAYER_TWILIO_ACCOUNT_SID || '';
  },
  get TWILIO_AUTH_TOKEN() {
    return process.env.TWILIO_AUTH_TOKEN || process.env.VOXLAYER_TWILIO_AUTH_TOKEN || '';
  },
  get CALL_FROM_NUMBER() {
    return process.env.VOXLAYER_CALL_FROM_NUMBER || process.env.VOXLAYER_TWILIO_PHONE_NUMBER || '';
  },
  get RECORD_CALLS() {
    const raw = process.env.VOXLAYER_RECORD_CALLS;
    return raw === undefined ? true : truthy(raw);
  },

  // --- WhatsApp ---
  get USER_WHATSAPP_NUMBER() {
    return process.env.USER_WHATSAPP_NUMBER || '';
  },
  get TWILIO_WHATSAPP_FROM() {
    return process.env.TWILIO_WHATSAPP_FROM || '+14155238886';
  },

  // --- Webhook / bridge wiring ---
  get WEBHOOK_BASE_URL() {
    return process.env.VOXLAYER_WEBHOOK_BASE_URL || '';
  },
  get OUTBOUND_TWIML_URL() {
    return process.env.VOXLAYER_OUTBOUND_TWIML_URL || '';
  },
  get RECORDING_STATUS_CALLBACK_URL() {
    return process.env.VOXLAYER_RECORDING_STATUS_CALLBACK_URL || '';
  },
  get MEDIA_STREAM_URL() {
    return process.env.VOXLAYER_MEDIA_STREAM_URL || '';
  },
  get BRIDGE_HOST() {
    return process.env.VOXLAYER_BRIDGE_HOST || '0.0.0.0';
  },
  get BRIDGE_PORT() {
    return parseInt(process.env.VOXLAYER_BRIDGE_PORT || '8765', 10);
  },
  get BRIDGE_PATH() {
    return process.env.VOXLAYER_BRIDGE_PATH || '/media-stream';
  },

  // --- Gemini ---
  get GEMINI_API_KEY() {
    return process.env.GEMINI_API_KEY || process.env.VOXLAYER_GEMINI_API_KEY || '';
  },
  get GEMINI_LIVE_MODEL() {
    return process.env.VOXLAYER_GEMINI_LIVE_MODEL || 'gemini-2.0-flash-live-preview';
  },
  get GEMINI_VOICE_NAME() {
    return process.env.VOXLAYER_GEMINI_VOICE_NAME || 'Kore';
  },
  get NORMALIZER_MODEL() {
    return process.env.VOXLAYER_NORMALIZER_MODEL || 'gemini-2.5-flash';
  },
  get EXTRACTOR_MODEL() {
    return process.env.VOXLAYER_EXTRACTOR_MODEL || 'gemini-2.5-flash';
  },
  get NORMALIZER_FALLBACK_MODEL() {
    return process.env.VOXLAYER_NORMALIZER_FALLBACK_MODEL || 'gemini-2.0-flash';
  },
  get EXTRACTOR_FALLBACK_MODEL() {
    return process.env.VOXLAYER_EXTRACTOR_FALLBACK_MODEL || 'gemini-2.0-flash';
  },
  get NORMALIZER_API_KEY() {
    return process.env.VOXLAYER_NORMALIZER_GEMINI_API_KEY || '';
  },

  // --- Whisper (local Python faster-whisper via server/voxlayer/whisper_worker.py) ---
  get PYTHON_BIN() {
    return process.env.VOXLAYER_PYTHON_BIN || 'python';
  },
  get WHISPER_MODEL() {
    return process.env.VOXLAYER_WHISPER_MODEL || 'small';
  },
  get WHISPER_DEVICE() {
    return process.env.VOXLAYER_WHISPER_DEVICE || 'cuda';
  },
  get WHISPER_COMPUTE_TYPE() {
    return process.env.VOXLAYER_WHISPER_COMPUTE_TYPE || 'float16';
  },
  get WHISPER_LANGUAGE() {
    return process.env.VOXLAYER_WHISPER_LANGUAGE || 'en';
  },
  get WHISPER_FALLBACK_TO_CPU() {
    return this.getBool('VOXLAYER_WHISPER_FALLBACK_TO_CPU', true);
  },

  // --- Storage directories (for audio/transcript artifacts) ---
  dataPath(subdirKey, defaultSubdir) {
    const base = process.env.VOXLAYER_DATA_DIR || path.join(ROOT_DIR, 'voxlayer_data');
    const sub = process.env[subdirKey] || defaultSubdir;
    if (path.isAbsolute(sub)) return sub;
    return path.join(base, sub);
  },

  getBool(key, defaultVal = true) {
    const raw = process.env[key];
    if (raw === undefined) return defaultVal;
    return truthy(raw);
  },

  // --- Automation toggles ---
  get AUTO_TRANSCRIBE() {
    return this.getBool('VOXLAYER_AUTO_TRANSCRIBE', true);
  },
  get AUTO_BUILD_FINAL_TRANSCRIPT() {
    return this.getBool('VOXLAYER_AUTO_BUILD_FINAL_TRANSCRIPT', true);
  },
  get AUTO_NORMALIZE() {
    return this.getBool('VOXLAYER_AUTO_NORMALIZE', true);
  },
  get AUTO_EXTRACT() {
    return this.getBool('VOXLAYER_AUTO_EXTRACT', true);
  },
  get AUTO_UPDATE_RESULTS() {
    return this.getBool('VOXLAYER_AUTO_UPDATE_RESULTS', true);
  },
};

export default Config;

