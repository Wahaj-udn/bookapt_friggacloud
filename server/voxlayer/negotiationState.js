import NegotiationRecord from '../models/NegotiationRecord.js';
import { NegotiationOutcome, toDate } from '../contracts/bookingRequest.js';

/**
 * Per-booking negotiation state machine.
 * Direct port of bookapt/negotiation_state.py, persisted to MongoDB (negotiation_records).
 */

export const NegotiationState = Object.freeze({
  NEW: 'new',
  IN_CALL: 'in_call',
  HELD_PENDING_APPROVAL: 'held_pending_approval',
  BOOKED: 'booked',
  NO_AVAILABILITY: 'no_availability',
  DECLINED: 'declined',
  WRONG_NUMBER: 'wrong_number',
  VOICEMAIL: 'voicemail',
  ESCALATE_TO_HUMAN: 'escalate_to_human',
});

export const TERMINAL_STATES = new Set([
  NegotiationState.BOOKED,
  NegotiationState.NO_AVAILABILITY,
  NegotiationState.DECLINED,
  NegotiationState.WRONG_NUMBER,
  NegotiationState.VOICEMAIL,
  NegotiationState.ESCALATE_TO_HUMAN,
]);

export async function load(bookingId) {
  const doc = await NegotiationRecord.findOne({ bookingId }).lean();
  if (!doc) {
    return {
      bookingId,
      state: NegotiationState.NEW,
      callCount: 0,
      callSids: [],
      heldOfferStart: null,
      heldOfferEnd: null,
      lastOutcome: null,
      updatedAt: new Date().toISOString(),
      history: [],
    };
  }
  return {
    bookingId: doc.bookingId,
    state: doc.state,
    callCount: doc.callCount || 0,
    callSids: doc.callSids || [],
    heldOfferStart: doc.heldOfferStart || null,
    heldOfferEnd: doc.heldOfferEnd || null,
    lastOutcome: doc.lastOutcome || null,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
    history: doc.history || [],
  };
}

export async function save(record) {
  const updated = await NegotiationRecord.findOneAndUpdate(
    { bookingId: record.bookingId },
    {
      $set: {
        bookingId: record.bookingId,
        state: record.state,
        callCount: record.callCount,
        callSids: record.callSids,
        heldOfferStart: record.heldOfferStart,
        heldOfferEnd: record.heldOfferEnd,
        lastOutcome: record.lastOutcome,
        history: record.history,
      },
    },
    { upsert: true, new: true }
  ).lean();
  return updated;
}

export async function markCallStarted(bookingId, callSid) {
  const record = await load(bookingId);
  record.state = NegotiationState.IN_CALL;
  record.callCount += 1;
  record.callSids.push(callSid);
  record.history.push({
    event: 'call_started',
    call_sid: callSid,
    at: new Date().toISOString(),
  });
  await save(record);
  return record;
}

export async function markHeldPendingApproval(bookingId, heldStart, heldEnd, reason = '') {
  const hStart = toDate(heldStart);
  const hEnd = toDate(heldEnd);
  const hStartIso = hStart ? hStart.toISOString() : String(heldStart);
  const hEndIso = hEnd ? hEnd.toISOString() : String(heldEnd);

  const record = await load(bookingId);
  record.state = NegotiationState.HELD_PENDING_APPROVAL;
  record.heldOfferStart = hStartIso;
  record.heldOfferEnd = hEndIso;
  record.lastOutcome = NegotiationOutcome.PENDING_USER_APPROVAL;
  record.history.push({
    event: 'held_pending_approval',
    held_start: hStartIso,
    held_end: hEndIso,
    reason,
    at: new Date().toISOString(),
  });
  await save(record);
  return record;
}

export async function markResolved(bookingId, outcome) {
  const record = await load(bookingId);
  const terminalMap = {
    [NegotiationOutcome.BOOKED]: NegotiationState.BOOKED,
    [NegotiationOutcome.NO_AVAILABILITY]: NegotiationState.NO_AVAILABILITY,
    [NegotiationOutcome.DECLINED]: NegotiationState.DECLINED,
    [NegotiationOutcome.WRONG_NUMBER]: NegotiationState.WRONG_NUMBER,
    [NegotiationOutcome.VOICEMAIL]: NegotiationState.VOICEMAIL,
    [NegotiationOutcome.ESCALATE_TO_HUMAN]: NegotiationState.ESCALATE_TO_HUMAN,
    [NegotiationOutcome.PENDING_USER_APPROVAL]: NegotiationState.HELD_PENDING_APPROVAL,
  };
  record.state = terminalMap[outcome] || record.state;
  record.lastOutcome = outcome;
  record.history.push({
    event: 'resolved',
    outcome,
    at: new Date().toISOString(),
  });
  await save(record);
  return record;
}

export async function approveHeldOffer(bookingId) {
  const record = await load(bookingId);
  if (record.state !== NegotiationState.HELD_PENDING_APPROVAL) {
    throw new Error(
      `Cannot approve booking ${bookingId}: state is '${record.state}', ` +
        `expected '${NegotiationState.HELD_PENDING_APPROVAL}'.`
    );
  }
  record.history.push({
    event: 'user_approved_hold',
    at: new Date().toISOString(),
  });
  await save(record);
  return record;
}

export function buildPriorOfferSummary(record) {
  if (!record?.heldOfferStart || !record?.heldOfferEnd) {
    return '';
  }
  return (
    `You have called this business before about this booking. They offered ` +
    `an appointment from ${record.heldOfferStart} to ${record.heldOfferEnd}, ` +
    `which your client has now approved. Confirm this exact slot on this call, ` +
    `and mention that you spoke with them previously about it.`
  );
}

export async function isPendingApproval(bookingId) {
  const record = await load(bookingId);
  return record.state === NegotiationState.HELD_PENDING_APPROVAL;
}

export async function listPendingApprovals() {
  const docs = await NegotiationRecord.find({
    state: NegotiationState.HELD_PENDING_APPROVAL,
  }).lean();
  return docs;
}

