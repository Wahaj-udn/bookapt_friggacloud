import express from 'express';
import BusinessRecord from '../models/BusinessRecord.js';
import Booking from '../models/Booking.js';
import * as calendarReader from '../calendarReader.js';

export function createDashboardRouter() {
  const router = express.Router();

  router.get('/', async (req, res) => {
    try {
      const savedProviders = await BusinessRecord.find({}).sort({ createdAt: -1 }).lean();
      const recentBookingsRaw = await Booking.find({})
        .populate('businessRecord')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

      const recentBookings = recentBookingsRaw.map((b) => ({
        id: b._id,
        title: b.businessRecord?.title || 'Unknown Provider',
        target_type: b.businessRecord?.targetType || '',
        phone: b.businessRecord?.phone || '',
        preferred_slot_start: b.preferredSlot?.start || null,
        preferred_slot_end: b.preferredSlot?.end || null,
        max_date: b.maxDate,
        required_duration_min: b.requiredDurationMin,
        status: b.status,
        created_at: b.createdAt,
      }));

      const userInfo = await calendarReader.getUserInfo();
      const userName = req.session?.userName || userInfo?.name || 'Wahaj';

      res.json({
        user_name: userName,
        calendar_connected: Boolean(userInfo),
        calendar_email: userInfo?.email || null,
        saved_providers: savedProviders.map((p) => ({
          id: p._id,
          title: p.title,
          target_type: p.targetType,
          phone: p.phone,
          created_at: p.createdAt,
        })),
        recent_bookings: recentBookings,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createDashboardRouter;

