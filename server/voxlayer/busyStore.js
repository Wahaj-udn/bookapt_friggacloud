import BusyBlockRecord from '../models/BusyBlockRecord.js';
import { formatLocalDate, toDate } from '../contracts/bookingRequest.js';

/**
 * Per-booking busy-block cache persisted in MongoDB (busy_blocks collection).
 * Direct port of bookapt/busy_store.py.
 */

export async function save(bookingId, busyBlocks, maxDate, timezoneName = '') {
  const normalized = (busyBlocks || []).map(([start, end]) => {
    const s = toDate(start);
    const e = toDate(end);
    return {
      start: s ? s.toISOString() : String(start),
      end: e ? e.toISOString() : String(end),
    };
  });

  await BusyBlockRecord.findOneAndUpdate(
    { bookingId },
    {
      $set: {
        bookingId,
        timezone: timezoneName,
        maxDate: formatLocalDate(maxDate),
        blocks: normalized,
      },
    },
    { upsert: true, new: true }
  );
}

export async function load(bookingId) {
  const doc = await BusyBlockRecord.findOne({ bookingId }).lean();
  if (!doc) return null;
  return {
    booking_id: doc.bookingId,
    busy_blocks: doc.blocks || [],
  };
}

export async function exists(bookingId) {
  const count = await BusyBlockRecord.countDocuments({ bookingId });
  return count > 0;
}

/**
 * Check whether a proposed slot overlaps any busy block.
 * Returns [overlaps: boolean, block: {start, end} | null].
 */
export async function hasOverlap(bookingId, proposedStart, proposedEnd) {
  const data = await load(bookingId);
  if (!data) return [false, null];

  const pStart = toDate(proposedStart);
  const pEnd = toDate(proposedEnd);
  if (!pStart || !pEnd) return [false, null];

  for (const block of data.busy_blocks || []) {
    const bStart = toDate(block.start);
    const bEnd = toDate(block.end);
    if (!bStart || !bEnd) continue;

    // Standard overlap test: A overlaps B <=> A.start < B.end && A.end > B.start
    if (pStart < bEnd && pEnd > bStart) {
      return [true, block];
    }
  }

  return [false, null];
}

export default { save, load, exists, hasOverlap };

