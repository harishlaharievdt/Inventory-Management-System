import { Router } from 'express';
import { authMiddleware } from '../../middlewares/authMiddleware.js';
import { EventsController } from './events.controller.js';
import { sseHub as defaultSseHub, type SseHub } from './sse.hub.js';

export function createEventsRouter(hub: SseHub = defaultSseHub): Router {
  const router = Router();
  const controller = new EventsController(hub);

  router.post('/sse-token', authMiddleware, (req, res) => {
    controller.issueSseToken(req, res);
  });

  router.get('/stream', (req, res, next) => {
    controller.stream(req, res, next);
  });

  return router;
}

export const eventsRouter = createEventsRouter();
