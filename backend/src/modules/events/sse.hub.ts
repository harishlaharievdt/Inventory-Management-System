import crypto from 'node:crypto';
import type { Response } from 'express';
import { logger } from '../../config/logger.js';

export type SseEventName =
  | 'connected'
  | 'heartbeat'
  | 'inventory.updated'
  | 'transaction.created'
  | 'dashboard.updated'
  | 'simulator.updated';

interface SseClient {
  id: string;
  userId: string;
  res: Response;
  connectedAt: string;
}

interface SseTicket {
  userId: string;
  username: string;
  expiresAtMs: number;
}

const TICKET_TTL_MS = 30_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000;

export class SseHub {
  private readonly clients = new Map<string, SseClient>();
  private readonly tickets = new Map<string, SseTicket>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(private readonly heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS) {}

  createTicket(userId: string, username: string): { ticket: string; expiresInSeconds: number } {
    this.purgeExpiredTickets();
    const ticket = crypto.randomBytes(24).toString('hex');
    this.tickets.set(ticket, {
      userId,
      username,
      expiresAtMs: Date.now() + TICKET_TTL_MS,
    });
    return {
      ticket,
      expiresInSeconds: Math.floor(TICKET_TTL_MS / 1000),
    };
  }

  consumeTicket(ticket: string): { userId: string; username: string } | null {
    this.purgeExpiredTickets();
    const entry = this.tickets.get(ticket);
    if (!entry) {
      return null;
    }
    // Single-use ticket: delete immediately on validation
    this.tickets.delete(ticket);
    if (entry.expiresAtMs < Date.now()) {
      return null;
    }
    return {
      userId: entry.userId,
      username: entry.username,
    };
  }

  private purgeExpiredTickets(): void {
    const now = Date.now();
    for (const [token, ticket] of this.tickets.entries()) {
      if (ticket.expiresAtMs < now) {
        this.tickets.delete(token);
      }
    }
  }

  addClient(userId: string, res: Response): string {
    const clientId = crypto.randomUUID();
    const connectedAt = new Date().toISOString();

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const client: SseClient = { id: clientId, userId, res, connectedAt };
    this.clients.set(clientId, client);
    this.ensureHeartbeatRunning();

    const cleanup = (): void => {
      this.removeClient(clientId);
    };
    res.on('close', cleanup);
    res.on('error', cleanup);

    this.writeEventToClient(client, 'connected', {
      clientId,
      message: 'Real-time SSE stream connected',
      timestamp: connectedAt,
    });

    logger.info({ clientId, activeClients: this.clients.size }, 'SSE client connected');
    return clientId;
  }

  removeClient(clientId: string): void {
    if (!this.clients.has(clientId)) {
      return;
    }
    this.clients.delete(clientId);
    logger.info({ clientId, activeClients: this.clients.size }, 'SSE client disconnected');

    if (this.clients.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  broadcast(eventName: SseEventName, payload: Record<string, unknown>): void {
    if (this.clients.size === 0) {
      return;
    }

    const eventId = crypto.randomUUID();
    const frame = this.formatFrame(eventName, payload, eventId);

    for (const [clientId, client] of this.clients.entries()) {
      if (client.res.writableEnded || client.res.destroyed) {
        this.removeClient(clientId);
        continue;
      }
      try {
        client.res.write(frame);
      } catch (err) {
        logger.warn({ err, clientId }, 'Failed to write SSE frame; removing client');
        this.removeClient(clientId);
      }
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }

  closeAll(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const [clientId, client] of this.clients.entries()) {
      try {
        if (!client.res.writableEnded) {
          client.res.end();
        }
      } catch {
        // Ignore close errors during shutdown
      }
      this.clients.delete(clientId);
    }
    this.tickets.clear();
  }

  private ensureHeartbeatRunning(): void {
    if (this.heartbeatTimer) {
      return;
    }

    this.heartbeatTimer = setInterval(() => {
      this.broadcast('heartbeat', {
        timestamp: new Date().toISOString(),
        clients: this.clients.size,
      });
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref();
  }

  private writeEventToClient(
    client: SseClient,
    eventName: SseEventName,
    payload: Record<string, unknown>
  ): void {
    const frame = this.formatFrame(eventName, payload, crypto.randomUUID());
    try {
      client.res.write(frame);
    } catch {
      this.removeClient(client.id);
    }
  }

  private formatFrame(
    eventName: SseEventName,
    payload: Record<string, unknown>,
    eventId: string
  ): string {
    return `id: ${eventId}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  }
}

export const sseHub = new SseHub();
