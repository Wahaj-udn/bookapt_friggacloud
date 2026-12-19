import express from 'express';
import * as pipelineRetryQueue from '../voxlayer/pipelineRetryQueue.js';
import * as calendarReader from '../calendarReader.js';

export function createAdminRouter() {
  const router = express.Router();

  router.get('/retry-queue', async (_req, res) => {
    try {
      const entries = await pipelineRetryQueue.listQueue();
      res.json({ count: entries.length, entries });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/retry-pipeline', async (_req, res) => {
    try {
      const result = await pipelineRetryQueue.retryAll({
        onAfterRecord: async (bookingDoc, extraction) => {
          if (bookingDoc) {
            await calendarReader.maybeAddBookedEvent(bookingDoc, extraction);
          }
        },
      });
      const status = result.failed === 0 ? 200 : 207;
      res.status(status).json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createAdminRouter;

