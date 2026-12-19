import mongoose from 'mongoose';

const pipelineRetryJobSchema = new mongoose.Schema(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    bookingId: { type: String, required: true, index: true },
    callSid: { type: String, required: true },
    recordingPath: { type: String, default: '' },
    recordingDuration: { type: Number, default: 0 },
    failedStep: { type: String, default: '' },
    error: { type: String, default: '' },
    attempts: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'abandoned'],
      default: 'pending',
    },
    lastAttemptAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'pipeline_retry_jobs',
  }
);

export const PipelineRetryJob = mongoose.model('PipelineRetryJob', pipelineRetryJobSchema);
export default PipelineRetryJob;

