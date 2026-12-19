import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { v4 as uuidv4 } from 'uuid';
import { connectDB, disconnectDB } from '../server/db.js';
import BusinessRecord from '../server/models/BusinessRecord.js';
import Booking from '../server/models/Booking.js';
import { bookingLoader } from '../server/bookingLoader.js';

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
  await Booking.deleteMany({});
  await BusinessRecord.deleteMany({});
});

describe('bookingLoader', () => {
  it('reconstructs a BookingRequest from MongoDB documents', async () => {
    const provider = await BusinessRecord.create({
      title: 'Dr. Smith — Apollo Clinic',
      targetType: 'doctor',
      phone: '+11234567890',
    });

    const bookingId = uuidv4();
    await Booking.create({
      _id: bookingId,
      businessRecord: provider._id,
      maxDate: new Date('2026-09-20T00:00:00Z'),
      requiredDurationMin: 30,
      fittingSlots: [
        { start: new Date('2026-09-12T10:00:00Z'), end: new Date('2026-09-12T12:00:00Z') },
      ],
      preferredSlot: {
        start: new Date('2026-09-12T10:00:00Z'),
        end: new Date('2026-09-12T10:30:00Z'),
      },
      useCalendar: false,
      specialInstructions: 'Follow-up for blood work results.',
    });

    const req = await bookingLoader(bookingId);
    expect(req.bookingId).toBe(bookingId);
    expect(req.businessName).toBe('Dr. Smith — Apollo Clinic');
    expect(req.businessPhone).toBe('+11234567890');
    expect(req.targetType).toBe('doctor');
    expect(req.requiredDurationMinutes).toBe(30);
    expect(req.fittingSlots).toHaveLength(1);
    expect(req.specialInstructions).toBe('Follow-up for blood work results.');
  });

  it('throws if bookingId does not exist', async () => {
    await expect(bookingLoader('non-existent-id')).rejects.toThrow(/not found/);
  });
});

