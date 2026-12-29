import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clientEnv } from '../../../shared/config/env';
import { requestSseTicket } from '../services/realtime.service';
import type {
  LiveTransactionNotification,
  SimulationRunStatus,
  SimulatorStatusResponse,
  SseConnectionStatus,
} from '../types/realtime.types';

const MAX_NOTIFICATIONS = 6;
const MAX_RECONNECT_DELAY_MS = 15_000;

export function useInventoryEvents(enabled: boolean) {
  const queryClient = useQueryClient();
  const [connectionStatus, setConnectionStatus] = useState<SseConnectionStatus>(
    enabled ? 'connecting' : 'disconnected'
  );
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<LiveTransactionNotification[]>([]);

  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const abortController = new AbortController();

    const cleanupConnection = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (abortController.signal.aborted) return;
      cleanupConnection();
      setConnectionStatus('reconnecting');

      const delay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * Math.pow(2, retryAttemptRef.current));
      retryAttemptRef.current += 1;

      reconnectTimerRef.current = window.setTimeout(() => {
        if (!abortController.signal.aborted) {
          void connectStream();
        }
      }, delay);
    };

    const invalidateInventoryQueries = () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    };

    const connectStream = async () => {
      if (abortController.signal.aborted) return;
      setConnectionStatus(hasConnectedOnceRef.current ? 'reconnecting' : 'connecting');

      try {
        const { ticket } = await requestSseTicket(abortController.signal);

        const streamUrl = `${clientEnv.VITE_API_BASE_URL}/events/stream?ticket=${encodeURIComponent(ticket)}`;
        const source = new EventSource(streamUrl);
        eventSourceRef.current = source;

        source.addEventListener('connected', (event: MessageEvent<string>) => {
          retryAttemptRef.current = 0;
          setConnectionStatus('connected');

          try {
            const parsed = JSON.parse(event.data) as { timestamp?: string };
            if (parsed.timestamp) {
              setLastHeartbeatAt(parsed.timestamp);
            }
          } catch {
            // Ignore malformed timestamp
          }

          if (hasConnectedOnceRef.current) {
            invalidateInventoryQueries();
            void queryClient.invalidateQueries({ queryKey: ['simulator'] });
          }
          hasConnectedOnceRef.current = true;
        });

        source.addEventListener('heartbeat', (event: MessageEvent<string>) => {
          try {
            const parsed = JSON.parse(event.data) as { timestamp?: string };
            if (parsed.timestamp) {
              setLastHeartbeatAt(parsed.timestamp);
            }
          } catch {
            // Ignore
          }
        });

        source.addEventListener('transaction.created', (event: MessageEvent<string>) => {
          try {
            const data = JSON.parse(event.data) as Omit<LiveTransactionNotification, 'id'>;
            const entry: LiveTransactionNotification = {
              ...data,
              id: data.transaction_id || crypto.randomUUID(),
            };
            setNotifications((prev) => [entry, ...prev].slice(0, MAX_NOTIFICATIONS));
          } catch {
            // Ignore malformed payload
          }
          invalidateInventoryQueries();
        });

        source.addEventListener('inventory.updated', () => {
          invalidateInventoryQueries();
        });

        source.addEventListener('dashboard.updated', () => {
          invalidateInventoryQueries();
        });

        source.addEventListener('simulator.updated', (event: MessageEvent<string>) => {
          try {
            const run = JSON.parse(event.data) as SimulationRunStatus;
            queryClient.setQueryData<SimulatorStatusResponse>(['simulator', 'status'], {
              consumerStatus: run.consumerStatus,
              currentRun: run,
            });
          } catch {
            void queryClient.invalidateQueries({ queryKey: ['simulator'] });
          }
        });

        source.onerror = () => {
          if (!abortController.signal.aborted) {
            scheduleReconnect();
          }
        };
      } catch {
        scheduleReconnect();
      }
    };

    void connectStream();

    return () => {
      abortController.abort();
      cleanupConnection();
    };
  }, [enabled, queryClient]);

  return {
    connectionStatus: enabled ? connectionStatus : 'disconnected',
    lastHeartbeatAt,
    notifications,
    dismissNotification,
    clearNotifications,
  };
}
