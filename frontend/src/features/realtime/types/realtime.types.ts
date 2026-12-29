export type SseConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface LiveTransactionNotification {
  id: string;
  transaction_id: string;
  event_id: string;
  product_id: string;
  product_name: string;
  transaction_type: 'purchase' | 'sale';
  quantity: number;
  fifo_total_cost: string;
  occurred_at: string;
}

export interface SimulationRunStatus {
  runId: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  totalEvents: number;
  eventsPublished: number;
  eventsProcessed: number;
  eventsFailed: number;
  consumerStatus: 'running' | 'stopped';
  startedAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface SimulatorStatusResponse {
  consumerStatus: 'running' | 'stopped';
  currentRun: SimulationRunStatus | null;
}
