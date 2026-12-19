import express from 'express';
import BusinessRecord from '../models/BusinessRecord.js';

export function createProvidersRouter() {
  const router = express.Router();

  router.get('/', async (_req, res) => {
    try {
      const providers = await BusinessRecord.find({}).sort({ createdAt: -1 }).lean();
      res.json(
        providers.map((p) => ({
          id: p._id,
          title: p.title,
          target_type: p.targetType,
          phone: p.phone,
          created_at: p.createdAt,
        }))
      );
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/', async (req, res) => {
    try {
      let { provider_type = '', business_name = '', phone = '', address = '', notes = '' } =
        req.body || {};

      business_name = String(business_name).trim();
      phone = String(phone).trim();
      provider_type = String(provider_type).trim() || 'Other';
      address = String(address).trim();
      notes = String(notes).trim();

      if (!business_name) {
        return res.status(400).json({ error: 'Business name is required' });
      }
      if (!phone) {
        return res.status(400).json({ error: 'Phone number is required' });
      }

      let title = business_name;
      if (address) title = `${business_name} — ${address}`;
      if (notes) title = `${title} (${notes})`;

      const created = await BusinessRecord.create({
        title,
        targetType: provider_type.toLowerCase(),
        phone,
      });

      res.status(201).json({
        id: created._id,
        title: created.title,
        target_type: created.targetType,
        phone: created.phone,
        created_at: created.createdAt,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const provider = await BusinessRecord.findById(req.params.id).lean();
      if (!provider) {
        return res.status(404).json({ error: 'Provider not found' });
      }
      res.json({
        id: provider._id,
        title: provider.title,
        target_type: provider.targetType,
        phone: provider.phone,
        created_at: provider.createdAt,
      });
    } catch (err) {
      res.status(404).json({ error: 'Provider not found' });
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      await BusinessRecord.findByIdAndDelete(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createProvidersRouter;

