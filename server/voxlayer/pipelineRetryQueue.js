import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import Config from '../config/index.js';
import PipelineRetryJob from '../models/PipelineRetryJob.js';
import Booking from '../models/Booking.js';
import * as transcriber from './transcriber.js';
import * as transcriptBuilder from './transcriptBuilder.js';
import * as normalizer from './normalizer.js';
import * as extractor from './extractor.js';
import * as resultStore from './resultStore.js';
import * as whatsappNotifier from './whatsappNotifier.js';

/**
 * Pipeline retry queue — MongoDB persistence for failed post-call pipeline runs.
 * Direct port of bookapt/pipeline_retry_queue.py.
 */

export async function enqueueFailure({ bookingId, callSid, recordingFile, error }) {
  const existing = await PipelineRetryJob.findOne({ callSid, status: 'pending' });
  if (existing) {
    existing.error = String(error || '');
    existing.attempts += 1;
    existing.lastAttemptAt = new Date();
    await existing.save();
    return existing.toObject();
  }

  const job = await PipelineRetryJob.create({
    jobId: uuidv4(),
    bookingId,
    callSid,
    recordingPath: String(recordingFile || ''),
    failedStep: 'post_call_pipeline',
    error: String(error || ''),
    attempts: 1,
    status: 'pending',
    lastAttemptAt: new Date(),
  });
  return job.toObject();
}

export async function listQueue() {
  return PipelineRetryJob.find({ status: 'pending' }).sort({ createdAt: -1 }).lean();
}

export async function removeEntry(callSid) {
  const res = await PipelineRetryJob.deleteMany({ callSid });
  return res.deletedCount > 0;
}

export async function retryAll({ onAfterRecord } = {}) {
  const entries = await listQueue();
  if (entries.length === 0) {
    return { retried: 0, succeeded: 0, failed: 0, failed_entries: [] };
  }

  let succeeded = 0;
  const failedEntries = [];

  for (const entry of entries) {
    const { callSid, bookingId, recordingPath } = entry;
    try {
      if (!recordingPath || !fs.existsSync(recordingPath)) {
        await removeEntry(callSid);
        continue;
      }

      const whisperDir = path.resolve(
        Config.dataPath('VOXLAYER_WHISPER_TRANSCRIPT_DIR', 'whisper_transcript')
      );
      const stem = path.basename(recordingPath, path.extname(recordingPath));
      let whisperPath = null;

      if (fs.existsSync(whisperDir)) {
        const match = fs.readdirSync(whisperDir).find((f) => f.includes(stem) && f.endsWith('.txt'));
        if (match) whisperPath = path.join(whisperDir, match);
      }

      if (!whisperPath) {
        whisperPath = await transcriber.transcribe(recordingPath);
      }

      const finalPath = transcriptBuilder.build(whisperPath, callSid);
      if (!finalPath) {
        throw new Error(`No conversation log found for callSid=${callSid}`);
      }

      const normalizedPath = await normalizer.normalize(finalPath);
      const extraction = await extractor.extract(normalizedPath);

      await resultStore.recordCallResult({
        bookingId,
        callSid,
        recordingFile: recordingPath,
        normalizedPath,
        extraction,
      });

      let businessName = 'the provider';
      const bookingRow = await Booking.findById(bookingId).populate('businessRecord').lean();
      if (bookingRow?.businessRecord?.title) {
        businessName = bookingRow.businessRecord.title;
      }

      await whatsappNotifier.sendResultNotification({
        bookingId,
        outcome: extraction.outcome,
        businessName,
        confirmedStart: extraction.confirmed_start_iso,
        confirmedEnd: extraction.confirmed_end_iso,
        heldOfferStart: extraction.held_offer_start_iso,
        heldOfferEnd: extraction.held_offer_end_iso,
        summary: extraction.summary,
      });

      if (onAfterRecord) {
        await onAfterRecord(bookingRow, extraction);
      }

      await removeEntry(callSid);
      succeeded += 1;
    } catch (err) {
      await enqueueFailure({
        bookingId,
        callSid,
        recordingFile: recordingPath,
        error: err.message,
      });
      failedEntries.push({ call_sid: callSid, error: err.message });
    }
  }

  return {
    retried: entries.length,
    succeeded,
    failed: failedEntries.length,
    failed_entries: failedEntries,
  };
}

export default { enqueueFailure, listQueue, removeEntry, retryAll };

