import { Client } from 'pg';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { pool } from '../../database/pool.js';
import { sseHub, type SseEventName, type SseHub } from './sse.hub.js';

const SSE_CHANNEL = 'inventory_sse_channel';

export type WorkerControlType = 'worker_status' | 'worker_outcome';

export interface WorkerControlMessage {
  kind: WorkerControlType;
  payload: Record<string, unknown>;
}

type BridgeEnvelope =
  | {
      kind?: 'sse';
      eventName: SseEventName;
      payload: Record<string, unknown>;
    }
  | WorkerControlMessage;

export type WorkerControlListener = (message: WorkerControlMessage) => void;

/**
 * Bridges cross-process SSE notifications and worker control signals
 * from the background Kafka Worker to the HTTP API process using PostgreSQL LISTEN / NOTIFY.
 */
export class PgSseBridge {
  private listenerClient: Client | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private readonly controlListeners = new Set<WorkerControlListener>();

  constructor(private readonly hub: SseHub = sseHub) {}

  onControl(listener: WorkerControlListener): () => void {
    this.controlListeners.add(listener);
    return () => {
      this.controlListeners.delete(listener);
    };
  }

  async publish(eventName: SseEventName, payload: Record<string, unknown>): Promise<void> {
    const serialized = JSON.stringify({ kind: 'sse', eventName, payload } satisfies BridgeEnvelope);
    // PostgreSQL NOTIFY payload limit is 8000 bytes; our event metadata is < 1 KB
    await pool.query('SELECT pg_notify($1, $2)', [SSE_CHANNEL, serialized]);
  }

  async publishControl(kind: WorkerControlType, payload: Record<string, unknown>): Promise<void> {
    const serialized = JSON.stringify({ kind, payload } satisfies BridgeEnvelope);
    await pool.query('SELECT pg_notify($1, $2)', [SSE_CHANNEL, serialized]);
  }

  async startListener(): Promise<void> {
    this.stopped = false;
    await this.connectAndListen();
  }

  private async connectAndListen(): Promise<void> {
    if (this.stopped) return;

    const client = new Client({
      connectionString: env.DATABASE_URL,
      ...(env.DATABASE_SSL
        ? { ssl: { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED } }
        : {}),
    });

    client.on('notification', (msg) => {
      if (msg.channel !== SSE_CHANNEL || !msg.payload) return;
      try {
        const parsed = JSON.parse(msg.payload) as BridgeEnvelope;
        if (parsed.kind === 'worker_status' || parsed.kind === 'worker_outcome') {
          for (const listener of this.controlListeners) {
            listener(parsed);
          }
          return;
        }
        if ('eventName' in parsed) {
          this.hub.broadcast(parsed.eventName, parsed.payload);
        }
      } catch (err) {
        logger.warn({ err }, 'Failed to parse PostgreSQL SSE bridge notification');
      }
    });

    client.on('error', (err) => {
      logger.warn({ err }, 'PostgreSQL SSE listener error; scheduling reconnect');
      this.scheduleReconnect();
    });

    client.on('end', () => {
      if (!this.stopped) {
        this.scheduleReconnect();
      }
    });

    try {
      await client.connect();
      await client.query(`LISTEN ${SSE_CHANNEL}`);
      this.listenerClient = client;
      logger.info({ channel: SSE_CHANNEL }, 'PostgreSQL SSE LISTEN bridge active');
    } catch (err) {
      logger.warn({ err }, 'PostgreSQL SSE listener could not connect; retrying in 5s');
      await client.end().catch(() => undefined);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    if (this.listenerClient) {
      const old = this.listenerClient;
      this.listenerClient = null;
      void old.end().catch(() => undefined);
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectAndListen();
    }, 5000);
    this.reconnectTimer.unref();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.listenerClient) {
      const client = this.listenerClient;
      this.listenerClient = null;
      await client.end().catch(() => undefined);
    }
  }
}

export const pgSseBridge = new PgSseBridge();
