import { Activity, Database, Radio, RefreshCw, Wifi } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { Card, CardContent, CardHeader } from '../../../shared/components/ui/Card';
import { formatDateTime } from '../../../shared/utils/formatters';
import { useRealtime } from '../../realtime/hooks/useRealtime';
import type { SystemHealthData } from '../types/dashboard.types';

export function LiveEventStatusCard({
  health,
  isLoading,
  isError,
  onRefresh,
}: {
  health: SystemHealthData | undefined;
  isLoading: boolean;
  isError: boolean;
  onRefresh: () => void;
}) {
  const pgUp = health?.services.postgres.connected ?? false;
  const redpandaUp = health?.services.redpanda === 'up';
  const { connectionStatus, lastHeartbeatAt } = useRealtime();

  return (
    <Card>
      <CardHeader
        title="Live Event Status"
        description="Real-time ingestion & infrastructure pulse"
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
        }
      />
      <CardContent className="space-y-3.5">
        <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-indigo-600" />
            <span className="text-sm font-medium text-slate-700">API Gateway</span>
          </div>
          {isError ? (
            <Badge variant="danger">Unreachable</Badge>
          ) : (
            <Badge variant={health?.status === 'ok' ? 'success' : 'warning'}>
              {health?.status === 'ok' ? 'Healthy' : 'Degraded'}
            </Badge>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-indigo-600" />
            <div>
              <span className="text-sm font-medium text-slate-700 block">PostgreSQL</span>
              {pgUp && health && (
                <span className="text-[11px] text-slate-500">
                  Latency: {health.services.postgres.latencyMs}ms
                </span>
              )}
            </div>
          </div>
          <Badge variant={pgUp ? 'success' : 'danger'}>{pgUp ? 'Connected' : 'Offline'}</Badge>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-indigo-600" />
            <div>
              <span className="text-sm font-medium text-slate-700 block">Redpanda Stream</span>
              <span className="text-[11px] text-slate-500">Topic: inventory-events</span>
            </div>
          </div>
          <Badge variant={redpandaUp ? 'success' : 'danger'}>
            {redpandaUp ? 'Streaming' : 'Offline'}
          </Badge>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Wifi className="w-4 h-4 text-indigo-600" />
            <div>
              <span className="text-sm font-medium text-slate-700 block">SSE Live Stream</span>
              {lastHeartbeatAt && (
                <span className="text-[11px] text-slate-500">
                  Last pulse: {formatDateTime(lastHeartbeatAt)}
                </span>
              )}
            </div>
          </div>
          <Badge
            variant={
              connectionStatus === 'connected'
                ? 'success'
                : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
                  ? 'warning'
                  : 'danger'
            }
          >
            {connectionStatus}
          </Badge>
        </div>

        <p className="text-[11px] text-slate-400 pt-1">
          SSE pushes instant updates on PostgreSQL commit; health polls every 15s.
        </p>
      </CardContent>
    </Card>
  );
}
