import express from 'express';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import twilio from 'twilio';
import Config from '../config/index.js';
import Booking from '../models/Booking.js';
import * as transcriber from './transcriber.js';
import * as transcriptBuilder from './transcriptBuilder.js';
import * as normalizer from './normalizer.js';
import * as extractor from './extractor.js';
import * as resultStore from './resultStore.js';
import * as whatsappNotifier from './whatsappNotifier.js';
import * as pipelineRetryQueue from './pipelineRetryQueue.js';
import * as calendarReader from '../calendarReader.js';

/**
 * Twilio voice webhook Express sub-router (mounted at /voxlayer).
 * Direct port of bookapt/server.py.
 */

const { VoiceResponse } = twilio.twiml;

function safeToken(value, fallback = 'unknown') {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_');
  return cleaned || fallback;
}

async function downloadRecordingMp3(recordingUrl, outputFile, accountSid, authToken) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  const auth = Buffer.from(`${accountSid}:${authToken}`, 'utf-8').toString('base64');
  const response = await axios.get(recordingUrl, {
    headers: { Authorization: `Basic ${auth}` },
    responseType: 'arraybuffer',
    timeout: 30_000,
  });
  fs.writeFileSync(outputFile, Buffer.from(response.data));
}

export function runPostCallPipeline({ recordingFile, bookingId, callSid, recordingDuration = 0 }) {
  setImmediate(async () => {
    try {
      const whisperPath = await transcriber.transcribe(recordingFile);
      console.info('voxlayer: whisper transcript saved ->', whisperPath);

      if (!Config.AUTO_BUILD_FINAL_TRANSCRIPT) return;
      const finalPath = transcriptBuilder.build(whisperPath, callSid);
      if (!finalPath) {
        console.warn(`voxlayer: no matching conversation log for callSid=${callSid}`);
        return;
      }
      console.info('voxlayer: final transcript saved ->', finalPath);

      if (!Config.AUTO_NORMALIZE) return;
      const normalizedPath = await normalizer.normalize(finalPath);
      console.info('voxlayer: normalized transcript saved ->', normalizedPath);

      if (!Config.AUTO_EXTRACT) return;
      const extraction = await extractor.extract(normalizedPath);
      console.info(
        `voxlayer: extraction complete for callSid=${callSid} outcome=${extraction.outcome}`
      );

      if (!Config.AUTO_UPDATE_RESULTS) return;
      await resultStore.recordCallResult({
        bookingId,
        callSid,
        recordingFile,
        normalizedPath,
        extraction,
        callDurationSeconds: recordingDuration,
      });

      // Sync Booking status in MongoDB
      const bookingDoc = await Booking.findById(bookingId).populate('businessRecord');
      if (bookingDoc) {
        const statusMap = {
          booked: 'booked',
          pending_user_approval: 'held_pending_approval',
          no_availability: 'no_availability',
          declined: 'declined',
          wrong_number: 'wrong_number',
          voicemail: 'voicemail',
          escalate_to_human: 'escalate_to_human',
        };
        bookingDoc.status = statusMap[extraction.outcome] || 'escalate_to_human';
        bookingDoc.lastCallSid = callSid;
        await bookingDoc.save();
      }

      // WhatsApp notification
      try {
        const businessName = bookingDoc?.businessRecord?.title || 'the provider';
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
      } catch (waErr) {
        console.warn('voxlayer: WhatsApp notification error:', waErr.message);
      }

      // Google Calendar write-back
      try {
        if (bookingDoc) {
          const eventLink = await calendarReader.maybeAddBookedEvent(bookingDoc, extraction);
          if (eventLink) {
            console.info('voxlayer: calendar event created ->', eventLink);
          }
        }
      } catch (calErr) {
        console.warn('voxlayer: Google Calendar write-back error:', calErr.message);
      }
    } catch (err) {
      console.error(`voxlayer: post-call pipeline failed for callSid=${callSid}:`, err.message);
      try {
        await pipelineRetryQueue.enqueueFailure({
          bookingId,
          callSid,
          recordingFile,
          error: err.message,
        });
      } catch (qErr) {
        console.error(`voxlayer: could not enqueue retry for callSid=${callSid}:`, qErr.message);
      }
    }
  });
}

export function createVoxlayerRouter() {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'voxlayer-voice-webhook' });
  });

  router.post('/voice/outbound', (req, res) => {
    const response = new VoiceResponse();
    const streamUrl = Config.MEDIA_STREAM_URL;
    const bookingId = String(req.body?.booking_id || req.query?.booking_id || '').trim();
    const targetType = String(req.body?.target_type || req.query?.target_type || '').trim();
    const isFollowup = String(req.body?.is_followup || req.query?.is_followup || '0').trim();

    console.info(
      `voxlayer: POST /voice/outbound | bookingId=${bookingId} | targetType=${targetType} | streamUrl=${streamUrl || '(unset)'}`
    );

    if (streamUrl) {
      const connect = response.connect();
      const stream = connect.stream({ url: streamUrl, name: 'voxlayer-outbound' });
      if (bookingId) stream.parameter({ name: 'booking_id', value: bookingId });
      if (targetType) stream.parameter({ name: 'target_type', value: targetType });
      stream.parameter({ name: 'is_followup', value: isFollowup });
      response.pause({ length: 600 });
    } else {
      response.say('Voice stream is not configured. Please set VOXLAYER_MEDIA_STREAM_URL.');
      response.hangup();
    }

    res.type('text/xml').send(response.toString());
  });

  const handleRecording = async (req, res) => {
    const event = req.body || {};
    const callSid = event.CallSid || 'unknown';
    const recordingSid = event.RecordingSid || 'unknown';
    const recordingStatus = String(event.RecordingStatus || '').trim().toLowerCase();
    const recordingUrlBase = String(event.RecordingUrl || '').trim();
    const recordingDuration = Number(event.RecordingDuration || 0);
    const bookingId = String(req.query?.booking_id || event.booking_id || '').trim();

    if (recordingStatus !== 'completed') {
      return res.status(204).send();
    }
    if (!recordingUrlBase) {
      return res.status(400).send('missing RecordingUrl');
    }

    const accountSid = Config.TWILIO_ACCOUNT_SID;
    const authToken = Config.TWILIO_AUTH_TOKEN;
    if (!accountSid || !authToken) {
      console.error('voxlayer: cannot download recording, Twilio credentials not configured');
      return res.status(500).send('twilio credentials not configured');
    }

    const recordingsDir = path.resolve(Config.dataPath('VOXLAYER_RECORDINGS_DIR', 'recordings'));
    const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const filename = `${timestamp}_${safeToken(callSid, 'call')}_${safeToken(recordingSid, 'recording')}.mp3`;
    const outputFile = path.join(recordingsDir, filename);

    if (fs.existsSync(outputFile)) {
      return res.status(204).send();
    }

    try {
      await downloadRecordingMp3(`${recordingUrlBase}.mp3`, outputFile, accountSid, authToken);
      console.info('voxlayer: saved recording ->', outputFile);
      if (Config.AUTO_TRANSCRIBE) {
        runPostCallPipeline({
          recordingFile: outputFile,
          bookingId,
          callSid,
          recordingDuration,
        });
      }
      return res.status(204).send();
    } catch (err) {
      console.error(`voxlayer: failed to download recording sid=${recordingSid}:`, err.message);
      return res.status(502).send('failed to download recording');
    }
  };

  router.post('/voice/recording', handleRecording);
  router.post('/voice/recording/', handleRecording);

  return router;
}

export default createVoxlayerRouter;

