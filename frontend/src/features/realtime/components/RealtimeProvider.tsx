import type { ReactNode } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useInventoryEvents } from '../hooks/useInventoryEvents';
import { RealtimeContext } from '../hooks/useRealtime';

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const realtimeState = useInventoryEvents(isAuthenticated);

  return <RealtimeContext.Provider value={realtimeState}>{children}</RealtimeContext.Provider>;
}
