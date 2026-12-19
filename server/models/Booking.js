import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

const slotSchema = new mongoose.Schema(
  {
    start: { type: Date, required: true },
    end: { type: Date, required: true },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: uuidv4 },
    businessRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BusinessRecord',
      required: true,
    },
    preferredSlot: {
      start: { type: Date, default: null },
      end: { type: Date, default: null },
    },
    secondarySlot: {
      start: { type: Date, default: null },
      end: { type: Date, default: null },
    },
    maxDate: { type: Date, required: true },
    requiredDurationMin: { type: Number, required: true },
    useCalendar: { type: Boolean, default: true },
    specialInstructions: { type: String, default: '' },
    fittingSlots: { type: [slotSchema], default: [] },
    status: {
      type: String,
      enum: [
        'new',
        'in_call',
        'held_pending_approval',
        'booked',
        'no_availability',
        'declined',
        'wrong_number',
        'voicemail',
        'escalate_to_human',
      ],
      default: 'new',
    },
    lastCallSid: { type: String, default: null },
  },
  {
    timestamps: true,
  }
);

export const Booking = mongoose.model('Booking', bookingSchema);
export default Booking;

