import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDB, disconnectDB } from '../server/db.js';
import BusinessRecord from '../server/models/BusinessRecord.js';
import Booking from '../server/models/Booking.js';
import NegotiationRecord from '../server/models/NegotiationRecord.js';
import * as caller from '../server/voxlayer/caller.js';
import { createApp } from '../server/app.js';

let mongod;
let app;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
  app = createApp({ useMongoSession: false });
});

afterAll(async () => {
  await disconnectDB();
  await mongod.stop();
});

beforeEach(async () => {
  await Booking.deleteMany({});
  await BusinessRecord.deleteMany({});
  await NegotiationRecord.deleteMany({});
  vi.restoreAllMocks();
});

describe('Bookings & Providers routes', () => {
  it('creates provider, creates booking with 12h & 24h times, and starts call', async () => {
    const provRes = await request(app)
      .post('/api/providers')
      .send({
        provider_type: 'Barber',
        business_name: 'Downtown Barber',
        phone: '+919876543210',
        address: '12 Market St',
        notes: 'Ask for Ravi',
      });
    expect(provRes.status).toBe(201);
    expect(provRes.body.title).toBe('Downtown Barber — 12 Market St (Ask for Ravi)');
    const providerId = provRes.body.id;

    const bookRes = await request(app)
      .post('/api/bookings/create')
      .send({
        provider_id: providerId,
        preferred_date: '2026-10-25',
        preferred_time: '10:45 AM',
        secondary_time: '14:30',
        reason: 'Haircut and beard trim',
        use_calendar: false,
        calendar_window: 'this_week',
        duration: 45,
      });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking.status).toBe('new');
    expect(bookRes.body.booking.fitting_slots).toHaveLength(2);
    const bookingId = bookRes.body.booking.id;

    const statusRes = await request(app).get(`/api/bookings/${bookingId}/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({ status: 'new', done: false });

    vi.spyOn(caller, 'placeCall').mockResolvedValue('CA_TEST_MOCK_123');
    const callRes = await request(app).post(`/api/bookings/${bookingId}/start-call`);
    expect(callRes.status).toBe(200);
    expect(callRes.body.call_sid).toBe('CA_TEST_MOCK_123');
    expect(callRes.body.status).toBe('in_call');

    const detailRes = await request(app).get(`/api/bookings/${bookingId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.booking.status).toBe('in_call');
  });
});

