import axios from 'axios';
import { clearAuthSession, getStoredToken } from '../../features/auth/authStorage';
import { clientEnv } from '../config/env';

type UnauthorizedListener = () => void;
let onUnauthorizedCallback: UnauthorizedListener | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedListener): () => void {
  onUnauthorizedCallback = handler;
  return () => {
    if (onUnauthorizedCallback === handler) {
      onUnauthorizedCallback = null;
    }
  };
}

export const axiosClient = axios.create({
  baseURL: clientEnv.VITE_API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 10_000,
});

axiosClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

axiosClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const requestUrl = error.config?.url ?? '';
      if (!requestUrl.includes('/auth/login')) {
        clearAuthSession();
        if (onUnauthorizedCallback) {
          onUnauthorizedCallback();
        }
      }
    }
    return Promise.reject(error instanceof Error ? error : new Error('Request failed'));
  }
);
