import twilio from 'twilio';
import Config from '../config/index.js';

/**
 * WhatsApp notification module for BookAppt.ai.
 * Direct port of bookapt/whatsapp_notifier.py.
 */

function formatWhatsappNumber(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed.startsWith('whatsapp:')) {
    return `whatsapp:${trimmed}`;
  }
  return trimmed;
}

function getTwilioClient() {
  const sid = Config.TWILIO_ACCOUNT_SID;
  const token = Config.TWILIO_AUTH_TOKEN;
  if (!sid || !token) {
    throw new Error('Missing TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN');
  }
  return twilio(sid, token);
}

export function buildMessage({
  outcome,
  businessName,
  confirmedStart = null,
  confirmedEnd = null,
  heldOfferStart = null,
  heldOfferEnd = null,
  summary = '',
}) {
  const lines = [`*BookApt.ai — Call Result*\n*Business:* ${businessName}`];
  const outcomeClean = String(outcome || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  if (outcome === 'booked') {
    lines.push('✅ *Booked!*');
    if (confirmedStart) {
      const datePart = String(confirmedStart).slice(0, 10);
      const timePart = String(confirmedStart).slice(11, 16);
      lines.push(`📅 Date: ${datePart}  🕐 Time: ${timePart}`);
      if (confirmedEnd) {
        lines.push(`⏱ Until: ${String(confirmedEnd).slice(11, 16)}`);
      }
    }
  } else if (outcome === 'pending_user_approval') {
    lines.push('⚠️ *Hold offer — your approval needed*');
    if (heldOfferStart) {
      lines.push(
        `📅 Proposed: ${String(heldOfferStart).slice(0, 10)} at ${String(heldOfferStart).slice(11, 16)}`
      );
      if (heldOfferEnd) {
        lines.push(`⏱ Until: ${String(heldOfferEnd).slice(11, 16)}`);
      }
    }
    lines.push('\nReply *callback* to have the AI call back and confirm this slot.');
  } else if (outcome === 'no_availability') {
    lines.push('❌ *No availability found.*');
  } else if (outcome === 'voicemail') {
    lines.push('📵 *Went to voicemail — no appointment booked.*');
  } else if (outcome === 'wrong_number') {
    lines.push('📵 *Wrong number — please check the provider\'s phone.*');
  } else {
    lines.push(`ℹ️ *Status: ${outcomeClean}*`);
  }

  if (summary) {
    const shortSummary = summary.length > 300 ? `${summary.slice(0, 300)}…` : summary;
    lines.push(`\n_${shortSummary}_`);
  }

  lines.push('\n_BookApt.ai — your AI booking assistant_');
  return lines.join('\n');
}

export async function sendResultNotification({
  bookingId,
  outcome,
  businessName,
  confirmedStart = null,
  confirmedEnd = null,
  heldOfferStart = null,
  heldOfferEnd = null,
  summary = '',
}) {
  const toNumber = Config.USER_WHATSAPP_NUMBER.trim();
  const fromNumber = Config.TWILIO_WHATSAPP_FROM.trim();

  if (!toNumber || !fromNumber) {
    return false;
  }

  const body = buildMessage({
    outcome,
    businessName,
    confirmedStart,
    confirmedEnd,
    heldOfferStart,
    heldOfferEnd,
    summary,
  });

  try {
    const client = getTwilioClient();
    const msg = await client.messages.create({
      body,
      from: formatWhatsappNumber(fromNumber),
      to: formatWhatsappNumber(toNumber),
    });
    console.info(`WhatsApp notification sent for bookingId=${bookingId} sid=${msg.sid}`);
    return true;
  } catch (err) {
    console.error(`WhatsApp notification failed for bookingId=${bookingId}:`, err.message);
    return false;
  }
}

export default { sendResultNotification, buildMessage };

