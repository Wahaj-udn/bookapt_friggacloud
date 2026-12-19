import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import Config from './config/index.js';
import GoogleToken from './models/GoogleToken.js';
import * as busyStore from './voxlayer/busyStore.js';
import { formatLocalDate, toDate } from './contracts/bookingRequest.js';

/**
 * Google Calendar integration — credential storage in MongoDB, free/busy, event write-back.
 * Direct port of app/calendar_reader.py.
 */

export function createOAuthClient() {
  return new OAuth2Client(
    Config.GOOGLE_CLIENT_ID,
    Config.GOOGLE_CLIENT_SECRET,
    Config.GOOGLE_REDIRECT_URI
  );
}

export async function saveCredentials(tokens, userInfo = null) {
  const update = { tokens };
  if (userInfo?.email) update.email = userInfo.email;
  if (userInfo?.name) update.name = userInfo.name;
  await GoogleToken.findOneAndUpdate(
    { key: 'default' },
    { $set: update },
    { upsert: true, new: true }
  );
}

export async function loadCredentials() {
  const doc = await GoogleToken.findOne({ key: 'default' }).lean();
  if (!doc || !doc.tokens) return null;

  const client = createOAuthClient();
  client.setCredentials(doc.tokens);

  client.on('tokens', async (newTokens) => {
    const merged = { ...doc.tokens, ...newTokens };
    await saveCredentials(merged);
  });

  // Proactively refresh if expired and refresh_token exists
  const expiryDate = doc.tokens.expiry_date;
  if (expiryDate && Date.now() >= expiryDate - 60_000 && doc.tokens.refresh_token) {
    try {
      const { credentials } = await client.refreshAccessToken();
      await saveCredentials({ ...doc.tokens, ...credentials });
      client.setCredentials(credentials);
    } catch {
      return null;
    }
  }

  return { client, doc };
}

export async function clearCredentials() {
  await GoogleToken.deleteMany({ key: 'default' });
}

export async function getUserInfo() {
  const loaded = await loadCredentials();
  if (!loaded) return null;
  try {
    const oauth2 = google.oauth2({ version: 'v2', auth: loaded.client });
    const { data } = await oauth2.userinfo.get();
    return { email: data.email || null, name: data.name || null };
  } catch {
    if (loaded.doc.email || loaded.doc.name) {
      return { email: loaded.doc.email || null, name: loaded.doc.name || null };
    }
    return null;
  }
}

function getLocalTimezoneName() {
  if (Config.GOOGLE_CALENDAR_TIMEZONE) return Config.GOOGLE_CALENDAR_TIMEZONE;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
}

export async function fetchBusyBlocksForBooking(bookingId, preferredDate, maxDate) {
  const loaded = await loadCredentials();
  if (!loaded) {
    throw new Error('No Google Calendar credentials. Authenticate at /calendar/auth first.');
  }

  const pref = toDate(preferredDate);
  const maxD = toDate(maxDate);
  const qStart = new Date(pref.getFullYear(), pref.getMonth(), pref.getDate(), 0, 0, 0);
  const qEnd = new Date(maxD.getFullYear(), maxD.getMonth(), maxD.getDate(), 23, 59, 59);

  const calendar = google.calendar({ version: 'v3', auth: loaded.client });
  const resp = await calendar.freebusy.query({
    requestBody: {
      timeMin: qStart.toISOString(),
      timeMax: qEnd.toISOString(),
      items: [{ id: 'primary' }],
    },
  });

  const rawBusy = resp.data?.calendars?.primary?.busy || [];
  const busyPairs = rawBusy
    .map((b) => [new Date(b.start), new Date(b.end)])
    .sort((a, b) => a[0] - b[0]);

  await busyStore.save(bookingId, busyPairs, maxD, getLocalTimezoneName());
  return busyPairs;
}

function buildEventDescription({
  businessName,
  businessPhone,
  targetType,
  specialInstructions,
  summary,
  priceMentioned,
  businessConditions,
}) {
  const lines = ['Booked by BookApt.ai', '', `Provider: ${businessName}`];
  if (targetType) lines.push(`Type: ${targetType}`);
  if (businessPhone) lines.push(`Phone: ${businessPhone}`);
  if (specialInstructions) lines.push('', 'What you asked for:', specialInstructions);
  if (businessConditions) lines.push('', 'Notes from the business:', businessConditions);
  if (priceMentioned) lines.push(`Price mentioned: ${priceMentioned}`);
  if (summary) lines.push('', 'Call summary:', summary);
  lines.push('', 'Created automatically after the AI booking call.');
  return lines.join('\n');
}

function formatLocalIsoNoOffset(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
}

export async function maybeAddBookedEvent(bookingDoc, extraction) {
  if (String(extraction?.outcome || '').trim().toLowerCase() !== 'booked') {
    return null;
  }

  const start = toDate(extraction?.confirmed_start_iso);
  if (!start) return null;

  const duration = Number(bookingDoc?.requiredDurationMin || 30);
  let end = toDate(extraction?.confirmed_end_iso);
  if (!end || end <= start) {
    end = new Date(start.getTime() + duration * 60_000);
  }

  const loaded = await loadCredentials();
  if (!loaded) {
    throw new Error('No Google Calendar credentials. Reconnect at /calendar/auth.');
  }

  const scopeStr = String(loaded.doc?.tokens?.scope || '');
  if (scopeStr && !scopeStr.includes('calendar.events')) {
    throw new Error(
      'Calendar is connected read-only. Disconnect and reconnect at /calendar/auth so BookApt.ai can add events.'
    );
  }

  const provider = bookingDoc?.businessRecord || {};
  const businessName = provider.title || 'Appointment';
  const targetType = provider.targetType || '';
  const businessPhone = provider.phone || '';
  const tzName = getLocalTimezoneName();

  const summary = targetType
    ? `${targetType.charAt(0).toUpperCase() + targetType.slice(1)} — ${businessName}`
    : businessName;

  const calendar = google.calendar({ version: 'v3', auth: loaded.client });
  const created = await calendar.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary,
      description: buildEventDescription({
        businessName,
        businessPhone,
        targetType,
        specialInstructions: bookingDoc?.specialInstructions || '',
        summary: String(extraction?.summary || ''),
        priceMentioned: String(extraction?.price_mentioned || ''),
        businessConditions: String(extraction?.business_conditions || ''),
      }),
      start: { dateTime: formatLocalIsoNoOffset(start), timeZone: tzName },
      end: { dateTime: formatLocalIsoNoOffset(end), timeZone: tzName },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 60 },
          { method: 'popup', minutes: 15 },
        ],
      },
    },
  });

  return created.data?.htmlLink || created.data?.id || null;
}

export default {
  createOAuthClient,
  saveCredentials,
  loadCredentials,
  clearCredentials,
  getUserInfo,
  fetchBusyBlocksForBooking,
  maybeAddBookedEvent,
};

