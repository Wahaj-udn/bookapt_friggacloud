import * as busyStore from './busyStore.js';
import { formatLocalDate, toDate } from '../contracts/bookingRequest.js';

/**
 * Deterministic slot-fit checking — exposed to the live Gemini agent as a tool call.
 * Direct port of bookapt/slot_matcher.py.
 */
export class SlotMatcher {
  constructor(fittingSlots, maxDate, bookingId = null) {
    this._fittingSlots = fittingSlots || [];
    this._maxDate = maxDate instanceof Date ? maxDate : toDate(maxDate);
    this._bookingId = bookingId;
  }

  /**
   * Checks (in order):
   *   1. Basic sanity (start before end)
   *   2. Hard deadline (proposed end date must be on/before max_date)
   *   3. Busy-block overlap (via busyStore)
   */
  async check(proposedStart, proposedEnd) {
    const start = toDate(proposedStart);
    const end = toDate(proposedEnd);

    if (!start || !end) {
      return {
        fits: false,
        reason: 'invalid_range: invalid start or end datetime',
        conflict: null,
      };
    }

    // 1. Sanity
    if (start >= end) {
      return {
        fits: false,
        reason: 'invalid_range: start must be before end',
        conflict: null,
      };
    }

    // 2. Max-date ceiling (compare YYYY-MM-DD strings)
    const endDateStr = formatLocalDate(end);
    const maxDateStr = formatLocalDate(this._maxDate);
    if (maxDateStr && endDateStr > maxDateStr) {
      return {
        fits: false,
        reason: `exceeds_deadline: latest allowed date is ${maxDateStr}`,
        conflict: null,
      };
    }

    // 3. Busy-block check
    if (this._bookingId) {
      try {
        if (await busyStore.exists(this._bookingId)) {
          const [overlaps, block] = await busyStore.hasOverlap(this._bookingId, start, end);
          if (overlaps) {
            return {
              fits: false,
              reason: `conflicts_with_existing_event: ${block?.start || '?'} → ${block?.end || '?'}`,
              conflict: block,
            };
          }
          return {
            fits: true,
            reason: 'slot_is_free',
            conflict: null,
          };
        }
      } catch (err) {
        console.warn(`busyStore check failed for booking ${this._bookingId}:`, err.message);
      }
    }

    // No cache (non-calendar booking) -> accept within deadline
    return {
      fits: true,
      reason: 'no_calendar_connected_slot_accepted',
      conflict: null,
    };
  }

  async resolveToolCall(args) {
    if (!args || !args.proposed_start_iso || !args.proposed_end_iso) {
      return {
        fits: false,
        reason: 'parse_error: missing proposed_start_iso or proposed_end_iso',
        conflict: null,
      };
    }

    const start = toDate(args.proposed_start_iso);
    const end = toDate(args.proposed_end_iso);
    if (!start || !end) {
      return {
        fits: false,
        reason: `parse_error: invalid ISO datetime (${args.proposed_start_iso}, ${args.proposed_end_iso})`,
        conflict: null,
      };
    }

    try {
      return await this.check(start, end);
    } catch (err) {
      return { fits: false, reason: `internal_error: ${err.message}`, conflict: null };
    }
  }

  static toolSchema() {
    return {
      name: 'check_slot_fits',
      description:
        "Check whether a proposed appointment date and time is free on the client's calendar and within their deadline. " +
        'Call this EVERY TIME the business proposes a specific time before accepting or rejecting it. ' +
        'Never decide availability yourself — always call this tool and follow its result.',
      parameters: {
        type: 'object',
        properties: {
          proposed_start_iso: {
            type: 'string',
            description: "ISO 8601 datetime of the proposed appointment start (e.g. '2026-10-31T10:00:00').",
          },
          proposed_end_iso: {
            type: 'string',
            description: "ISO 8601 datetime of the proposed appointment end (e.g. '2026-10-31T10:45:00').",
          },
        },
        required: ['proposed_start_iso', 'proposed_end_iso'],
      },
    };
  }
}

export default SlotMatcher;

