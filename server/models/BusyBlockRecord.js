import mongoose from 'mongoose';

const busyBlockSchema = new mongoose.Schema(
  {
    start: { type: String, required: true },
    end: { type: String, required: true },
  },
  { _id: false }
);

const busyBlockRecordSchema = new mongoose.Schema(
  {
    bookingId: { type: String, required: true, unique: true, index: true },
    blocks: { type: [busyBlockSchema], default: [] },
  },
  {
    timestamps: true,
    collection: 'busy_blocks',
  }
);

export const BusyBlockRecord = mongoose.model('BusyBlockRecord', busyBlockRecordSchema);
export default BusyBlockRecord;

