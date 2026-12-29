import { sseHub, type SseEventName } from './sse.hub.js';

export interface TransactionCommittedNotification {
  transaction_id: string;
  event_id: string;
  product_uuid: string;
  product_code: string;
  product_name: string;
  transaction_type: 'purchase' | 'sale';
  quantity: number;
  fifo_total_cost: string;
  occurred_at: string;
  current_quantity: number;
  total_inventory_cost: string;
  average_cost_per_unit: string;
}

export interface IInventoryEventNotifier {
  notifyTransactionCommitted(payload: TransactionCommittedNotification): void;
}

export interface SseBroadcaster {
  broadcast(eventName: SseEventName, payload: Record<string, unknown>): void;
}

export class SseInventoryNotifier implements IInventoryEventNotifier {
  constructor(private readonly hub: SseBroadcaster = sseHub) {}

  notifyTransactionCommitted(payload: TransactionCommittedNotification): void {
    this.hub.broadcast('inventory.updated', {
      product_uuid: payload.product_uuid,
      product_id: payload.product_code,
      product_name: payload.product_name,
      current_quantity: payload.current_quantity,
      total_inventory_cost: payload.total_inventory_cost,
      average_cost_per_unit: payload.average_cost_per_unit,
      occurred_at: payload.occurred_at,
    });

    this.hub.broadcast('transaction.created', {
      transaction_id: payload.transaction_id,
      event_id: payload.event_id,
      product_id: payload.product_code,
      product_name: payload.product_name,
      transaction_type: payload.transaction_type,
      quantity: payload.quantity,
      fifo_total_cost: payload.fifo_total_cost,
      occurred_at: payload.occurred_at,
    });

    this.hub.broadcast('dashboard.updated', {
      reason: 'transaction_committed',
      transaction_type: payload.transaction_type,
      product_id: payload.product_code,
      timestamp: new Date().toISOString(),
    });
  }
}

export const sseInventoryNotifier = new SseInventoryNotifier();
