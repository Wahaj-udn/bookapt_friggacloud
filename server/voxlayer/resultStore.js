import fs from 'fs';
import CallResultRecord from '../models/CallResultRecord.js';
import { CallResult, NegotiationOutcome, isValidOutcome, toDate } from '../contracts/bookingRequest.js';
import * as negotiationState from './negotiationState.js';

/**
 * Aggregate per-call results into MongoDB (call_results collection),
 * and advance the booking's negotiation state accordingly.
 * Direct port of bookapt/result_store.py.
 */

function getCallDurationSeconds(recordingFile) {
  try {
    if (!recordingFile || !fs.existsSync(recordingFile)) return 0;
    const stats = fs.statSync(recordingFile);
    // Rough fallback if no MP3 header parser is used; caller/server can pass duration directly
    return stats.size > 0 ? 0 : 0;
  } catch {
    return 0;
  }
}

export async function recordCallResult({
  bookingId,
  callSid,
  recordingFile = '',
  normalizedPath = '',
  extraction = {},
  callDurationSeconds = null,
}) {
  let doc = await CallResultRecord.findOne({ bookingId });
  if (!doc) {
    doc = await CallResultRecord.create({ bookingId, calls: [] });
  }

  const existing = doc.calls.find((c) => c.callSid === callSid);
  if (existing) {
    return existing;
  }

  const rawOutcome = extraction.outcome || NegotiationOutcome.ESCALATE_TO_HUMAN;
  const outcome = isValidOutcome(rawOutcome)
    ? rawOutcome
    : NegotiationOutcome.ESCALATE_TO_HUMAN;

  const duration =
    callDurationSeconds != null
      ? Number(callDurationSeconds)
      : getCallDurationSeconds(recordingFile);

  const result = new CallResult({
    bookingId,
    callSid,
    outcome,
    confirmedStart: toDate(extraction.confirmed_start_iso),
    confirmedEnd: toDate(extraction.confirmed_end_iso),
    priceMentioned: String(extraction.price_mentioned || ''),
    heldOfferStart: toDate(extraction.held_offer_start_iso),
    heldOfferEnd: toDate(extraction.held_offer_end_iso),
    businessConditions: String(extraction.business_conditions || ''),
    summary: String(extraction.summary || ''),
    transcriptText: String(extraction.transcript_text || ''),
    recordingPath: String(recordingFile || ''),
    callDurationSeconds: duration,
    startedAt: new Date(),
    rawExtra: { normalized_transcript_path: String(normalizedPath || '') },
  });

  const callRecord = {
    callSid: result.callSid,
    outcome: result.outcome,
    confirmedStart: result.confirmedStart ? result.confirmedStart.toISOString() : null,
    confirmedEnd: result.confirmedEnd ? result.confirmedEnd.toISOString() : null,
    priceMentioned: result.priceMentioned,
    heldOfferStart: result.heldOfferStart ? result.heldOfferStart.toISOString() : null,
    heldOfferEnd: result.heldOfferEnd ? result.heldOfferEnd.toISOString() : null,
    businessConditions: result.businessConditions,
    summary: result.summary,
    transcriptText: result.transcriptText,
    recordingPath: result.recordingPath,
    callDurationSeconds: result.callDurationSeconds,
    startedAt: result.startedAt.toISOString(),
    normalizedTranscriptPath: String(normalizedPath || ''),
    recordedAt: new Date().toISOString(),
    rawExtra: result.rawExtra,
  };

  doc.calls.push(callRecord);
  await doc.save();

  // Advance negotiation state
  if (outcome === NegotiationOutcome.PENDING_USER_APPROVAL) {
    if (result.heldOfferStart && result.heldOfferEnd) {
      await negotiationState.markHeldPendingApproval(
        bookingId,
        result.heldOfferStart,
        result.heldOfferEnd,
        'business offer outside auto-accept rules'
      );
    } else {
      await negotiationState.markResolved(bookingId, NegotiationOutcome.ESCALATE_TO_HUMAN);
    }
  } else {
    await negotiationState.markResolved(bookingId, outcome);
  }

  return callRecord;
}

export async function getBookingHistory(bookingId) {
  const doc = await CallResultRecord.findOne({ bookingId }).lean();
  if (!doc) {
    return { booking_id: bookingId, calls: [] };
  }
  return {
    booking_id: doc.bookingId,
    calls: doc.calls || [],
  };
}

export async function getHistoryIndex() {
  const docs = await CallResultRecord.find({}).lean();
  const index = {};
  for (const doc of docs) {
    const calls = doc.calls || [];
    const latest = calls[calls.length - 1];
    if (latest) {
      index[doc.bookingId] = {
        booking_id: doc.bookingId,
        latest_outcome: latest.outcome,
        latest_call_sid: latest.callSid,
        latest_summary: latest.summary,
        updated_at: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : latest.recordedAt,
      };
    }
  }
  return index;
}

export default { recordCallResult, getBookingHistory, getHistoryIndex };

