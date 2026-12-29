import { createContext, useContext } from 'react';
import type { LiveTransactionNotification, SseConnectionStatus } from '../types/realtime.types';

export interface RealtimeContextValue {
  connectionStatus: SseConnectionStatus;
  lastHeartbeatAt: string | null;
  notifications: LiveTransactionNotification[];
  dismissNotification: (id: string) => void;
  clearNotifications: () => void;
}

export const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime must be used inside RealtimeProvider');
  }
  return ctx;
}
