import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDB, disconnectDB } from '../server/db.js';
import BusyBlockRecord from '../server/models/BusyBlockRecord.js';
import * as busyStore from '../server/voxlayer/busyStore.js';
import SlotMatcher from '../server/voxlayer/slotMatcher.js';

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
});

afterAll(async () => {
  await disconnectDB();
  await mongod.stop();
});

beforeEach(async () => {
  await BusyBlockRecord.deleteMany({});
});

describe('SlotMatcher', () => {
  it('rejects invalid range where start >= end', async () => {
    const matcher = new SlotMatcher([], new Date('2026-10-31'));
    const res = await matcher.check(
      new Date('2026-10-25T10:00:00'),
      new Date('2026-10-25T10:00:00')
    );
    expect(res.fits).toBe(false);
    expect(res.reason).toContain('invalid_range');
  });

  it('rejects slot exceeding max_date ceiling', async () => {
    const matcher = new SlotMatcher([], new Date('2026-10-25'));
    const res = await matcher.check(
      new Date('2026-10-26T10:00:00'),
      new Date('2026-10-26T10:30:00')
    );
    expect(res.fits).toBe(false);
    expect(res.reason).toContain('exceeds_deadline');
  });

  it('detects busy block overlap via busyStore and accepts free slots', async () => {
    const bookingId = 'booking-slot-test';
    await busyStore.save(
      bookingId,
      [[new Date('2026-10-25T10:00:00'), new Date('2026-10-25T11:00:00')]],
      new Date('2026-10-31'),
      'Asia/Kolkata'
    );

    const matcher = new SlotMatcher([], new Date('2026-10-31'), bookingId);

    const conflictRes = await matcher.resolveToolCall({
      proposed_start_iso: '2026-10-25T10:30:00',
      proposed_end_iso: '2026-10-25T11:15:00',
    });
    expect(conflictRes.fits).toBe(false);
    expect(conflictRes.reason).toContain('conflicts_with_existing_event');

    const freeRes = await matcher.resolveToolCall({
      proposed_start_iso: '2026-10-25T11:00:00',
      proposed_end_iso: '2026-10-25T11:30:00',
    });
    expect(freeRes.fits).toBe(true);
    expect(freeRes.reason).toBe('slot_is_free');
  });

  it('accepts non-calendar bookings within deadline', async () => {
    const matcher = new SlotMatcher([], new Date('2026-10-31'), 'no-cache-id');
    const res = await matcher.check(
      new Date('2026-10-25T14:00:00'),
      new Date('2026-10-25T14:30:00')
    );
    expect(res.fits).toBe(true);
    expect(res.reason).toBe('no_calendar_connected_slot_accepted');
  });
});

