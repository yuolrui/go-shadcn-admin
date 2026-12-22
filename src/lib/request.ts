import axios, { type AxiosError } from 'axios';
import { toast } from 'sonner';
import type { ApiResponse } from '@/src/types';

// Access token held strictly in JS memory (never persisted to localStorage/sessionStorage)
let inMemoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function registerUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedHandler = handler;
}

export const http = axios.create({
  baseURL: '/api/v1',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

http.interceptors.request.use((config) => {
  if (inMemoryToken) {
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

http.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiResponse<unknown>>) => {
    const status = error.response?.status;
    const msg = error.response?.data?.msg || error.message || '请求失败，请稍后重试';
    const reqUrl = error.config?.url || '';

    if (status === 401 && !reqUrl.includes('/auth/login')) {
      inMemoryToken = null;
      toast.error(msg || '登录状态已过期，请重新登录');
      onUnauthorizedHandler?.();
    } else if (status === 403) {
      toast.error(msg || '权限不足，无法执行此操作');
    }

    return Promise.reject(new Error(msg));
  },
);

export async function apiRequest<T>(
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  url: string,
  options?: { params?: Record<string, unknown>; data?: unknown },
): Promise<ApiResponse<T>> {
  const res = await http.request<ApiResponse<T>>({
    method,
    url,
    params: options?.params,
    data: options?.data,
  });
  return res.data;
}
