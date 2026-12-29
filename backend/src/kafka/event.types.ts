export interface BaseInventoryEvent {
  event_id: string;
  event_version: 1;
  product_id: string;
  quantity: number;
  timestamp: string;
}

export interface PurchaseInventoryEvent extends BaseInventoryEvent {
  event_type: 'purchase';
  unit_price: string;
}

export interface SaleInventoryEvent extends BaseInventoryEvent {
  event_type: 'sale';
}

export type InventoryKafkaEvent = PurchaseInventoryEvent | SaleInventoryEvent;

export interface DlqEventEnvelope {
  failed_at: string;
  original_topic: string;
  partition: number;
  offset: string;
  key: string | null;
  error_code: string;
  error_message: string;
  raw_payload: string;
}
