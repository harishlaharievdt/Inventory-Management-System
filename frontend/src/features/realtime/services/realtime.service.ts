import { axiosClient } from '../../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../../shared/types/api.types';
import type { SimulationRunStatus, SimulatorStatusResponse } from '../types/realtime.types';

export async function requestSseTicket(
  signal?: AbortSignal
): Promise<{ ticket: string; expiresInSeconds: number }> {
  const response = await axiosClient.post<
    ApiSuccessResponse<{ ticket: string; expiresInSeconds: number }>
  >('/events/sse-token', undefined, signal ? { signal } : undefined);
  return response.data.data;
}

export async function triggerDemoSimulation(): Promise<SimulationRunStatus> {
  const response =
    await axiosClient.post<ApiSuccessResponse<{ run: SimulationRunStatus }>>('/simulator/run');
  return response.data.data.run;
}

export async function fetchSimulatorStatus(): Promise<SimulatorStatusResponse> {
  const response =
    await axiosClient.get<ApiSuccessResponse<SimulatorStatusResponse>>('/simulator/status');
  return response.data.data;
}
