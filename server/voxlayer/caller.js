import twilio from 'twilio';
import Config from '../config/index.js';
import * as negotiationState from './negotiationState.js';

/**
 * Outbound call placement via Twilio REST API.
 * Direct port of bookapt/caller.py.
 */

function appendQuery(baseUrl, params) {
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }
  return url.toString();
}

function getTwilioClient() {
  const sid = Config.TWILIO_ACCOUNT_SID;
  const token = Config.TWILIO_AUTH_TOKEN;
  if (!sid || !token) {
    throw new Error('Missing TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN in environment.');
  }
  return twilio(sid, token);
}

function buildTwimlUrl(booking) {
  const base = Config.OUTBOUND_TWIML_URL;
  if (!base) {
    throw new Error('Missing VOXLAYER_OUTBOUND_TWIML_URL in environment.');
  }
  return appendQuery(base, {
    booking_id: booking.bookingId,
    target_type: booking.targetType,
    is_followup: booking.isFollowupCall ? '1' : '0',
  });
}

async function place(booking) {
  const client = getTwilioClient();
  const fromNumber = booking.callFromNumber || Config.CALL_FROM_NUMBER;
  if (!fromNumber) {
    throw new Error('No from-number: set VOXLAYER_CALL_FROM_NUMBER or booking.callFromNumber.');
  }

  const payload = {
    to: booking.businessPhone,
    from: fromNumber,
    url: buildTwimlUrl(booking),
  };

  if (Config.RECORD_CALLS) {
    payload.record = true;
    payload.recordingChannels = 'mono';
    payload.recordingStatusCallbackEvent = ['completed'];
    const callback = Config.RECORDING_STATUS_CALLBACK_URL;
    if (callback) {
      payload.recordingStatusCallback = appendQuery(callback, {
        booking_id: booking.bookingId,
      });
      payload.recordingStatusCallbackMethod = 'POST';
    }
  }

  const call = await client.calls.create(payload);
  return String(call.sid);
}

export async function placeCall(booking) {
  booking.isFollowupCall = false;
  const callSid = await place(booking);
  await negotiationState.markCallStarted(booking.bookingId, callSid);
  return callSid;
}

export async function placeFollowupCall(booking) {
  const record = await negotiationState.load(booking.bookingId);
  booking.isFollowupCall = true;
  booking.priorOfferSummary = negotiationState.buildPriorOfferSummary(record);
  const callSid = await place(booking);
  await negotiationState.markCallStarted(booking.bookingId, callSid);
  return callSid;
}

export default { placeCall, placeFollowupCall };

