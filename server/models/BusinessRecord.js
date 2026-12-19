import mongoose from 'mongoose';

const businessRecordSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    targetType: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: false },
  }
);

export const BusinessRecord = mongoose.model('BusinessRecord', businessRecordSchema);
export default BusinessRecord;

