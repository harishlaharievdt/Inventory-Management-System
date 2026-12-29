import { axiosClient } from '../../shared/api/axiosClient';
import type { ApiSuccessResponse } from '../../shared/types/api.types';
import type { AuthUser, LoginPayload, LoginResponseData } from './auth.types';

export async function loginRequest(payload: LoginPayload): Promise<LoginResponseData> {
  const response = await axiosClient.post<ApiSuccessResponse<LoginResponseData>>(
    '/auth/login',
    payload
  );
  return response.data.data;
}

export async function fetchCurrentUserRequest(): Promise<AuthUser> {
  const response = await axiosClient.get<ApiSuccessResponse<{ user: AuthUser }>>('/auth/me');
  return response.data.data.user;
}
