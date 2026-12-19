/**
 * Shared data contract between voxlayer and the rest of BookAppt.ai.
 * Direct JS port of bookapt/models.py.
 */

export const NegotiationOutcome = Object.freeze({
  BOOKED: 'booked',
  PENDING_USER_APPROVAL: 'pending_user_approval',
  NO_AVAILABILITY: 'no_availability',
  DECLINED: 'declined',
  WRONG_NUMBER: 'wrong_number',
  VOICEMAIL: 'voicemail',
  ESCALATE_TO_HUMAN: 'escalate_to_human',
});

export const NEGOTIATION_OUTCOME_VALUES = Object.freeze(Object.values(NegotiationOutcome));

export function isValidOutcome(value) {
  return NEGOTIATION_OUTCOME_VALUES.includes(value);
}

/**
 * Parse an ISO8601 date/datetime string or Date into a Date (or null).
 */
export function toDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Format a Date as YYYY-MM-DD in local time (matches Python dt.date.isoformat()).
 */
export function formatLocalDate(d) {
  const dt = toDate(d);
  if (!dt) return null;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class SlotWindow {
  constructor({ start, end }) {
    this.start = toDate(start);
    this.end = toDate(end);
    if (!this.start || !this.end) {
      throw new Error(`Invalid SlotWindow start/end: ${start} / ${end}`);
    }
  }

  toJSON() {
    return {
      start: this.start.toISOString(),
      end: this.end.toISOString(),
    };
  }

  static fromJSON(data) {
    return new SlotWindow({ start: data.start, end: data.end });
  }
}

export class BookingRequest {
  constructor({
    bookingId,
    businessName,
    businessPhone,
    targetType,
    maxDate,
    requiredDurationMinutes,
    fittingSlots = [],
    specialInstructions = '',
    userDisplayName = 'the client',
    callFromNumber = '',
    isFollowupCall = false,
    priorOfferSummary = '',
    preferredSlotStart = null,
    secondarySlotStart = null,
  }) {
    this.bookingId = bookingId;
    this.businessName = businessName;
    this.businessPhone = businessPhone;
    this.targetType = targetType;
    this.maxDate = maxDate instanceof Date ? maxDate : toDate(maxDate);
    this.requiredDurationMinutes = Number(requiredDurationMinutes);
    this.fittingSlots = (fittingSlots || []).map((s) =>
      s instanceof SlotWindow ? s : new SlotWindow(s)
    );
    this.specialInstructions = specialInstructions || '';
    this.userDisplayName = userDisplayName || 'the client';
    this.callFromNumber = callFromNumber || '';
    this.isFollowupCall = Boolean(isFollowupCall);
    this.priorOfferSummary = priorOfferSummary || '';
    this.preferredSlotStart = toDate(preferredSlotStart);
    this.secondarySlotStart = toDate(secondarySlotStart);
  }

  toJSON() {
    return {
      booking_id: this.bookingId,
      business_name: this.businessName,
      business_phone: this.businessPhone,
      target_type: this.targetType,
      max_date: formatLocalDate(this.maxDate),
      required_duration_minutes: this.requiredDurationMinutes,
      fitting_slots: this.fittingSlots.map((s) => s.toJSON()),
      special_instructions: this.specialInstructions,
      user_display_name: this.userDisplayName,
      call_from_number: this.callFromNumber,
      is_followup_call: this.isFollowupCall,
      prior_offer_summary: this.priorOfferSummary,
      preferred_slot_start: this.preferredSlotStart ? this.preferredSlotStart.toISOString() : null,
      secondary_slot_start: this.secondarySlotStart ? this.secondarySlotStart.toISOString() : null,
    };
  }

  static fromJSON(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return new BookingRequest({
      bookingId: data.booking_id ?? data.bookingId,
      businessName: data.business_name ?? data.businessName,
      businessPhone: data.business_phone ?? data.businessPhone,
      targetType: data.target_type ?? data.targetType,
      maxDate: data.max_date ?? data.maxDate,
      requiredDurationMinutes: data.required_duration_minutes ?? data.requiredDurationMinutes,
      fittingSlots: (data.fitting_slots ?? data.fittingSlots ?? []).map((s) => SlotWindow.fromJSON(s)),
      specialInstructions: data.special_instructions ?? data.specialInstructions ?? '',
      userDisplayName: data.user_display_name ?? data.userDisplayName ?? 'the client',
      callFromNumber: data.call_from_number ?? data.callFromNumber ?? '',
      isFollowupCall: data.is_followup_call ?? data.isFollowupCall ?? false,
      priorOfferSummary: data.prior_offer_summary ?? data.priorOfferSummary ?? '',
      preferredSlotStart: data.preferred_slot_start ?? data.preferredSlotStart ?? null,
      secondarySlotStart: data.secondary_slot_start ?? data.secondarySlotStart ?? null,
    });
  }
}

export class CallResult {
  constructor({
    bookingId,
    callSid,
    outcome,
    confirmedStart = null,
    confirmedEnd = null,
    priceMentioned = '',
    heldOfferStart = null,
    heldOfferEnd = null,
    businessConditions = '',
    summary = '',
    transcriptText = '',
    recordingPath = '',
    callDurationSeconds = 0,
    startedAt = new Date(),
    rawExtra = {},
  }) {
    if (!isValidOutcome(outcome)) {
      throw new Error(`Invalid NegotiationOutcome: ${outcome}`);
    }
    this.bookingId = bookingId;
    this.callSid = callSid;
    this.outcome = outcome;
    this.confirmedStart = toDate(confirmedStart);
    this.confirmedEnd = toDate(confirmedEnd);
    this.priceMentioned = priceMentioned || '';
    this.heldOfferStart = toDate(heldOfferStart);
    this.heldOfferEnd = toDate(heldOfferEnd);
    this.businessConditions = businessConditions || '';
    this.summary = summary || '';
    this.transcriptText = transcriptText || '';
    this.recordingPath = recordingPath || '';
    this.callDurationSeconds = Number(callDurationSeconds || 0);
    this.startedAt = toDate(startedAt) || new Date();
    this.rawExtra = rawExtra || {};
  }

  toJSON() {
    return {
      booking_id: this.bookingId,
      call_sid: this.callSid,
      outcome: this.outcome,
      confirmed_start: this.confirmedStart ? this.confirmedStart.toISOString() : null,
      confirmed_end: this.confirmedEnd ? this.confirmedEnd.toISOString() : null,
      price_mentioned: this.priceMentioned,
      held_offer_start: this.heldOfferStart ? this.heldOfferStart.toISOString() : null,
      held_offer_end: this.heldOfferEnd ? this.heldOfferEnd.toISOString() : null,
      business_conditions: this.businessConditions,
      summary: this.summary,
      transcript_text: this.transcriptText,
      recording_path: this.recordingPath,
      call_duration_seconds: this.callDurationSeconds,
      started_at: this.startedAt.toISOString(),
      raw_extra: this.rawExtra,
    };
  }
}

