import mongoose from 'mongoose';

const negotiationRecordSchema = new mongoose.Schema(
  {
    bookingId: { type: String, required: true, unique: true, index: true },
    state: {
      type: String,
      enum: ['new', 'in_call', 'held_pending_approval', 'booked', 'no_availability'],
      default: 'new',
    },
    callCount: { type: Number, default: 0 },
    callSids: { type: [String], default: [] },
    heldOfferStart: { type: String, default: null },
    heldOfferEnd: { type: String, default: null },
    lastOutcome: { type: String, default: null },
    history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  {
    timestamps: { createdAt: false, updatedAt: 'updatedAt' },
    collection: 'negotiation_records',
  }
);

export const NegotiationRecord = mongoose.model('NegotiationRecord', negotiationRecordSchema);
export default NegotiationRecord;

