import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDB, disconnectDB } from '../server/db.js';
import NegotiationRecord from '../server/models/NegotiationRecord.js';
import * as negotiationState from '../server/voxlayer/negotiationState.js';
import { NegotiationOutcome } from '../server/contracts/bookingRequest.js';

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
  await NegotiationRecord.deleteMany({});
});

describe('negotiationState', () => {
  it('transitions NEW -> IN_CALL -> HELD_PENDING_APPROVAL -> approveHeldOffer -> BOOKED', async () => {
    const id = 'neg-test-1';

    const initial = await negotiationState.load(id);
    expect(initial.state).toBe(negotiationState.NegotiationState.NEW);

    const started = await negotiationState.markCallStarted(id, 'CA123');
    expect(started.state).toBe(negotiationState.NegotiationState.IN_CALL);
    expect(started.callCount).toBe(1);
    expect(started.callSids).toEqual(['CA123']);

    const held = await negotiationState.markHeldPendingApproval(
      id,
      new Date('2026-10-28T15:00:00Z'),
      new Date('2026-10-28T15:30:00Z'),
      'outside window'
    );
    expect(held.state).toBe(negotiationState.NegotiationState.HELD_PENDING_APPROVAL);
    expect(await negotiationState.isPendingApproval(id)).toBe(true);

    const summary = negotiationState.buildPriorOfferSummary(held);
    expect(summary).toContain('2026-10-28T15:00:00');

    const approved = await negotiationState.approveHeldOffer(id);
    expect(approved.history.some((h) => h.event === 'user_approved_hold')).toBe(true);

    const resolved = await negotiationState.markResolved(id, NegotiationOutcome.BOOKED);
    expect(resolved.state).toBe(negotiationState.NegotiationState.BOOKED);
    expect(resolved.lastOutcome).toBe('booked');
  });

  it('rejects approveHeldOffer when state is not HELD_PENDING_APPROVAL', async () => {
    const id = 'neg-test-2';
    await negotiationState.markCallStarted(id, 'CA999');
    await expect(negotiationState.approveHeldOffer(id)).rejects.toThrow(
      /expected 'held_pending_approval'/
    );
  });
});

