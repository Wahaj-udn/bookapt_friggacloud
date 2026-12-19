import express from 'express';
import twilio from 'twilio';
import Booking from '../models/Booking.js';
import { bookingLoader } from '../bookingLoader.js';
import * as caller from '../voxlayer/caller.js';
import * as negotiationState from '../voxlayer/negotiationState.js';

const { MessagingResponse } = twilio.twiml;

function twimlReply(body) {
  const resp = new MessagingResponse();
  resp.message(body);
  return resp.toString();
}

async function findMostRecentPendingBooking() {
  const pending = await negotiationState.listPendingApprovals();
  if (!pending || pending.length === 0) return null;
  pending.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  return pending[0].bookingId;
}

export function createWhatsappRouter() {
  const router = express.Router();

  router.post('/incoming', async (req, res) => {
    const body = String(req.body?.Body || '').trim().toLowerCase();
    const fromNumber = String(req.body?.From || '').trim();
    console.info(`WhatsApp incoming from=${fromNumber} body=${JSON.stringify(body)}`);

    if (!body.includes('callback')) {
      return res.status(200).send('');
    }

    const bookingId = await findMostRecentPendingBooking();
    if (!bookingId) {
      return res
        .type('text/xml')
        .send(
          twimlReply(
            "⚠️ No pending booking found that's waiting for approval. Nothing to call back about!"
          )
        );
    }

    try {
      await negotiationState.approveHeldOffer(bookingId);
      const bookingRequest = await bookingLoader(bookingId);
      const callSid = await caller.placeFollowupCall(bookingRequest);
      await Booking.findByIdAndUpdate(bookingId, {
        status: 'in_call',
        lastCallSid: callSid,
      });

      return res
        .type('text/xml')
        .send(
          twimlReply(
            `✅ Got it! The AI agent is calling back to confirm your appointment.\n` +
              `Call SID: ${callSid.slice(0, 20)}…\n\n` +
              `Results will be sent here once the call ends.`
          )
        );
    } catch (err) {
      console.error(`WhatsApp callback failed bookingId=${bookingId}:`, err.message);
      return res
        .type('text/xml')
        .send(
          twimlReply(
            `❌ Sorry, something went wrong placing the callback: ${err.message}\n` +
              `Please try again or check the web dashboard.`
          )
        );
    }
  });

  return router;
}

export default createWhatsappRouter;

