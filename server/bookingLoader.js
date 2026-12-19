import './models/BusinessRecord.js';
import Booking from './models/Booking.js';
import { BookingRequest, SlotWindow } from './contracts/bookingRequest.js';

/**
 * Booking loader — the seam between the host app and voxlayer.
 * Direct port of app/booking_loader.py.
 */
export async function bookingLoader(bookingId) {
  const row = await Booking.findById(bookingId).populate('businessRecord').lean();
  if (!row) {
    throw new Error(`Booking ${bookingId} not found in database`);
  }

  const provider = row.businessRecord || {};
  const fittingSlots = (row.fittingSlots || []).map(
    (s) => new SlotWindow({ start: s.start, end: s.end })
  );

  return new BookingRequest({
    bookingId: row._id,
    businessName: provider.title || '',
    businessPhone: provider.phone || '',
    targetType: provider.targetType || '',
    maxDate: row.maxDate,
    requiredDurationMinutes: row.requiredDurationMin,
    fittingSlots,
    specialInstructions: row.specialInstructions || '',
    userDisplayName: 'Wahaj',
    callFromNumber: '',
    isFollowupCall: false,
    priorOfferSummary: '',
    preferredSlotStart: row.preferredSlot?.start || null,
    secondarySlotStart: row.secondarySlot?.start || null,
  });
}

export default bookingLoader;

