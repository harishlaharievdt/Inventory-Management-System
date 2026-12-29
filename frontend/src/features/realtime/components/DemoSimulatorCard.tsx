import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { CheckCircle2, Play, Radio, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { Card, CardContent, CardHeader } from '../../../shared/components/ui/Card';
import type { ApiErrorResponse } from '../../../shared/types/api.types';
import { fetchSimulatorStatus, triggerDemoSimulation } from '../services/realtime.service';

export function DemoSimulatorCard() {
  const queryClient = useQueryClient();
  const [triggerError, setTriggerError] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ['simulator', 'status'],
    queryFn: fetchSimulatorStatus,
    refetchInterval: (query) =>
      query.state.data?.currentRun?.status === 'running' ? 2000 : 10_000,
  });

  const runMutation = useMutation({
    mutationFn: triggerDemoSimulation,
    onSuccess: (run) => {
      setTriggerError(null);
      queryClient.setQueryData(['simulator', 'status'], {
        consumerStatus: run.consumerStatus,
        currentRun: run,
      });
    },
    onError: (err) => {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setTriggerError(err.response?.data.message ?? 'Unable to start demo simulation.');
      } else {
        setTriggerError('Unexpected error starting simulation.');
      }
    },
  });

  const data = statusQuery.data;
  const run = data?.currentRun;
  const consumerRunning = (run?.consumerStatus ?? data?.consumerStatus) === 'running';
  const isBusy = runMutation.isPending || run?.status === 'running';

  return (
    <Card>
      <CardHeader
        title="Kafka Event Simulator"
        description="Publishes 8 sequential purchase & FIFO sale events via Redpanda"
        action={
          <Button
            size="sm"
            isLoading={isBusy}
            onClick={() => {
              setTriggerError(null);
              runMutation.mutate();
            }}
            leftIcon={<Play className="w-3.5 h-3.5" />}
          >
            {run?.status === 'running' ? 'Simulation Running...' : 'Run Demo Simulation'}
          </Button>
        }
      />
      <CardContent className="space-y-4">
        {triggerError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {triggerError}
          </div>
        )}

        {run?.errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {run.errorMessage}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Events Published
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {run ? `${String(run.eventsPublished)} / ${String(run.totalEvents)}` : '0 / 0'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Events Processed
            </p>
            <p className="mt-1 text-lg font-bold text-emerald-700 tabular-nums flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              {run?.eventsProcessed ?? 0}
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Events Failed
            </p>
            <p className="mt-1 text-lg font-bold text-rose-700 tabular-nums flex items-center gap-1.5">
              <XCircle className="w-4 h-4 text-rose-500" />
              {run?.eventsFailed ?? 0}
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Consumer Status
            </p>
            <div className="mt-1.5">
              <Badge variant={consumerRunning ? 'success' : 'warning'}>
                <Radio className="w-3 h-3" />
                {consumerRunning ? 'Running' : 'Stopped'}
              </Badge>
            </div>
          </div>
        </div>

        {run && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1 border-t border-slate-100">
            <span>
              Run status:{' '}
              <Badge
                variant={
                  run.status === 'completed'
                    ? 'success'
                    : run.status === 'failed'
                      ? 'danger'
                      : 'info'
                }
              >
                {run.status}
              </Badge>
            </span>
            <span className="font-mono text-[11px]">Run ID: {run.runId.slice(0, 8)}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
