import mongoose from 'mongoose';

const callEntrySchema = new mongoose.Schema(
  {
    callSid: { type: String, required: true },
    outcome: { type: String, required: true },
    confirmedStart: { type: String, default: null },
    confirmedEnd: { type: String, default: null },
    priceMentioned: { type: String, default: '' },
    heldOfferStart: { type: String, default: null },
    heldOfferEnd: { type: String, default: null },
    businessConditions: { type: String, default: '' },
    summary: { type: String, default: '' },
    transcriptText: { type: String, default: '' },
    recordingPath: { type: String, default: '' },
    callDurationSeconds: { type: Number, default: 0 },
    startedAt: { type: String, default: '' },
    normalizedTranscriptPath: { type: String, default: '' },
    recordedAt: { type: String, default: () => new Date().toISOString() },
    rawExtra: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const callResultRecordSchema = new mongoose.Schema(
  {
    bookingId: { type: String, required: true, unique: true, index: true },
    calls: { type: [callEntrySchema], default: [] },
  },
  {
    timestamps: true,
    collection: 'call_results',
  }
);

export const CallResultRecord = mongoose.model('CallResultRecord', callResultRecordSchema);
export default CallResultRecord;

