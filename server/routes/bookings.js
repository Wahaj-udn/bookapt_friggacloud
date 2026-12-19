import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import BusinessRecord from '../models/BusinessRecord.js';
import Booking from '../models/Booking.js';
import { SlotWindow } from '../contracts/bookingRequest.js';
import { bookingLoader } from '../bookingLoader.js';
import * as calendarReader from '../calendarReader.js';
import * as caller from '../voxlayer/caller.js';
import * as resultStore from '../voxlayer/resultStore.js';
import * as negotiationState from '../voxlayer/negotiationState.js';

/**
 * Parse user-entered date ("2026-09-12", "today", "tomorrow")
 * and time ("10:45 AM", "13:00", "1:00 PM") into a local Date.
 */
export function parseDateTime(dateStr, timeStr) {
  const rawDate = String(dateStr || '').trim().toLowerCase();
  if (!rawDate) throw new Error('Date is required');

  const now = new Date();
  let year;
  let month;
  let day;

  if (rawDate === 'today') {
    year = now.getFullYear();
    month = now.getMonth();
    day = now.getDate();
  } else if (rawDate === 'tomorrow') {
    const tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    year = tom.getFullYear();
    month = tom.getMonth();
    day = tom.getDate();
  } else {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate);
    if (!m) throw new Error(`Invalid date format: ${dateStr}`);
    year = Number(m[1]);
    month = Number(m[2]) - 1;
    day = Number(m[3]);
  }

  const rawTime = String(timeStr || '').trim().toUpperCase();
  if (!rawTime) throw new Error('Time is required');

  let hours = null;
  let minutes = null;

  // 12-hour format: 10:45 AM or 10:45AM
  const m12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/.exec(rawTime);
  if (m12) {
    let h = Number(m12[1]);
    const min = Number(m12[2]);
    const ampm = m12[3];
    if (h < 1 || h > 12 || min < 0 || min > 59) {
      throw new Error(`Could not parse time: ${timeStr}`);
    }
    if (ampm === 'AM' && h === 12) h = 0;
    if (ampm === 'PM' && h !== 12) h += 12;
    hours = h;
    minutes = min;
  } else {
    // 24-hour format: 13:00
    const m24 = /^(\d{1,2}):(\d{2})$/.exec(rawTime);
    if (m24) {
      const h = Number(m24[1]);
      const min = Number(m24[2]);
      if (h < 0 || h > 23 || min < 0 || min > 59) {
        throw new Error(`Could not parse time: ${timeStr}`);
      }
      hours = h;
      minutes = min;
    }
  }

  if (hours === null) {
    throw new Error(`Could not parse time: ${timeStr}`);
  }

  return new Date(year, month, day, hours, minutes, 0, 0);
}

export function buildManualSlots(prefStart, prefEnd, secStart = null, secEnd = null) {
  const slots = [];
  if (prefStart && prefEnd) {
    slots.push(new SlotWindow({ start: prefStart, end: prefEnd }));
  }
  if (secStart && secEnd) {
    slots.push(new SlotWindow({ start: secStart, end: secEnd }));
  }
  return slots;
}

export function mergeSlots(primary, extra) {
  const seen = new Set();
  const merged = [];
  for (const slot of [...primary, ...extra]) {
    const key = `${slot.start.toISOString()}|${slot.end.toISOString()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(slot);
  }
  merged.sort((a, b) => a.start - b.start);
  return merged;
}

function serializeBooking(doc) {
  const provider = doc.businessRecord || {};
  return {
    id: doc._id,
    business_record_id: provider._id || doc.businessRecord,
    title: provider.title || '',
    target_type: provider.targetType || '',
    phone: provider.phone || '',
    preferred_slot_start: doc.preferredSlot?.start || null,
    preferred_slot_end: doc.preferredSlot?.end || null,
    secondary_slot_start: doc.secondarySlot?.start || null,
    secondary_slot_end: doc.secondarySlot?.end || null,
    max_date: doc.maxDate,
    required_duration_min: doc.requiredDurationMin,
    use_calendar: doc.useCalendar,
    special_instructions: doc.specialInstructions || '',
    fitting_slots: doc.fittingSlots || [],
    status: doc.status,
    last_call_sid: doc.lastCallSid || null,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
  };
}

export function createBookingsRouter() {
  const router = express.Router();

  router.post('/create', async (req, res) => {
    try {
      const {
        provider_id,
        preferred_date = '',
        preferred_time = '',
        secondary_time = '',
        reason = '',
        use_calendar = false,
        calendar_window = 'this_week',
        duration = 30,
      } = req.body || {};

      if (!provider_id) {
        return res.status(400).json({ error: 'Please select a provider' });
      }

      const provider = await BusinessRecord.findById(provider_id).lean();
      if (!provider) {
        return res.status(404).json({ error: 'Provider not found' });
      }

      if (!String(preferred_date).trim() || !String(preferred_time).trim()) {
        return res
          .status(400)
          .json({ error: 'Please provide at least a preferred date and time' });
      }

      const durationMin = Number(duration) || 30;
      let prefStart;
      let prefEnd;
      let secStart = null;
      let secEnd = null;
      let maxDate;

      try {
        prefStart = parseDateTime(preferred_date, preferred_time);
        prefEnd = new Date(prefStart.getTime() + durationMin * 60_000);

        if (String(secondary_time).trim()) {
          secStart = parseDateTime(preferred_date, secondary_time);
          secEnd = new Date(secStart.getTime() + durationMin * 60_000);
        }

        const today = new Date();
        const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        let windowEnd;
        if (calendar_window === 'today') {
          windowEnd = todayMidnight;
        } else if (calendar_window === 'tomorrow') {
          windowEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
        } else {
          windowEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
        }

        const prefDay = new Date(
          prefStart.getFullYear(),
          prefStart.getMonth(),
          prefStart.getDate()
        );
        const candidates = [prefDay, windowEnd];
        if (secStart) {
          candidates.push(
            new Date(secStart.getFullYear(), secStart.getMonth(), secStart.getDate())
          );
        }
        maxDate = new Date(Math.max(...candidates.map((d) => d.getTime())));
      } catch (parseErr) {
        return res.status(400).json({ error: `Invalid date/time format: ${parseErr.message}` });
      }

      const bookingId = uuidv4();
      const fittingSlots = buildManualSlots(prefStart, prefEnd, secStart, secEnd);
      const useCalBool = use_calendar === true || use_calendar === 'on' || use_calendar === 'true';
      const warnings = [];

      if (useCalBool) {
        try {
          const busyBlocks = await calendarReader.fetchBusyBlocksForBooking(
            bookingId,
            prefStart,
            maxDate
          );
          if (!busyBlocks || busyBlocks.length === 0) {
            warnings.push(
              'Calendar connected but no busy blocks found — your calendar appears free in this period.'
            );
          }
        } catch (calErr) {
          warnings.push(`Calendar warning: ${calErr.message}. Booking will still be created.`);
        }
      }

      const created = await Booking.create({
        _id: bookingId,
        businessRecord: provider._id,
        preferredSlot: { start: prefStart, end: prefEnd },
        secondarySlot: { start: secStart, end: secEnd },
        maxDate,
        requiredDurationMin: durationMin,
        useCalendar: useCalBool,
        specialInstructions: String(reason || '').trim(),
        fittingSlots: fittingSlots.map((s) => ({ start: s.start, end: s.end })),
        status: 'new',
      });

      const populated = await Booking.findById(created._id).populate('businessRecord').lean();
      if (req.session) req.session.currentBookingId = bookingId;

      res.status(201).json({
        booking: serializeBooking(populated),
        warnings,
      });
    } catch (err) {
      res.status(500).json({ error: `Error creating booking: ${err.message}` });
    }
  });

  router.post('/:id/start-call', async (req, res) => {
    try {
      const bookingRequest = await bookingLoader(req.params.id);
      const callSid = await caller.placeCall(bookingRequest);
      await Booking.findByIdAndUpdate(req.params.id, {
        status: 'in_call',
        lastCallSid: callSid,
      });
      res.json({ ok: true, call_sid: callSid, status: 'in_call' });
    } catch (err) {
      res.status(500).json({ error: `Error placing call: ${err.message}` });
    }
  });

  router.get('/:id/status', async (req, res) => {
    try {
      const booking = await Booking.findById(req.params.id).lean();
      if (!booking) {
        return res.status(404).json({ error: 'not found' });
      }
      const history = await resultStore.getBookingHistory(req.params.id);
      const hasResult = Boolean(history.calls && history.calls.length > 0);
      const status = booking.status || 'new';
      res.json({
        status,
        done: (status !== 'new' && status !== 'in_call') || hasResult,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/:id/approve-hold', async (req, res) => {
    try {
      const bookingId = req.params.id;
      await negotiationState.approveHeldOffer(bookingId);
      const bookingRequest = await bookingLoader(bookingId);
      const callSid = await caller.placeFollowupCall(bookingRequest);
      await Booking.findByIdAndUpdate(bookingId, {
        status: 'in_call',
        lastCallSid: callSid,
      });
      res.json({ ok: true, call_sid: callSid, status: 'in_call' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/:id/decline-hold', async (req, res) => {
    try {
      const bookingId = req.params.id;
      await negotiationState.markResolved(bookingId, 'declined');
      await Booking.findByIdAndUpdate(bookingId, { status: 'declined' });
      res.json({ ok: true, status: 'declined' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const booking = await Booking.findById(req.params.id).populate('businessRecord').lean();
      if (!booking) {
        return res.status(404).json({ error: 'Booking not found' });
      }
      const callHistory = await resultStore.getBookingHistory(req.params.id);
      res.json({
        booking: serializeBooking(booking),
        call_history: callHistory,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createBookingsRouter;

