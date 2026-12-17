import type { SessionResponseDTO } from './profile';

const API_ROOT = '/api/v1';

type ErrorDetail = { path: string; code: string };

export type ApiRequestOptions = { signal?: AbortSignal; anonymous?: boolean } & (
  | { method?: 'GET' | 'HEAD'; body?: never }
  | { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown }
);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isErrorDetail(value: unknown): value is ErrorDetail {
  return isObject(value) && typeof value.path === 'string' && typeof value.code === 'string';
}

/** Pass a path such as `/me/settings` and use `void` for endpoints returning 204. */
export async function apiRequest<T = void>(path: string, options?: ApiRequestOptions): Promise<T> {
  const url = new URL(`${API_ROOT}${path}`, 'http://api.invalid');
  if (!path.startsWith('/') || path.startsWith('//') || !url.pathname.startsWith(`${API_ROOT}/`)) {
    throw new ApiError(0, 'INVALID_PATH', '请求地址无效。');
  }

  const init: RequestInit = { method: options?.method ?? 'GET', credentials: options?.anonymous ? 'omit' : 'include' };
  if (options?.signal) init.signal = options.signal;
  if (options?.body !== undefined) {
    let body: string | undefined;
    try {
      body = JSON.stringify(options.body);
    } catch {
      throw new ApiError(0, 'INVALID_BODY', '请求内容不是有效的 JSON。');
    }
    if (body === undefined) throw new ApiError(0, 'INVALID_BODY', '请求内容不是有效的 JSON。');
    init.body = body;
    init.headers = { 'Content-Type': 'application/json' };
  }

  let response: Response;
  try {
    response = await fetch(`${url.pathname}${url.search}`, init);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务，请重试。');
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    // Failed proxies and other non-JSON responses have no contract error to display.
  }

  if (response.ok) {
    if (isObject(payload) && Object.hasOwn(payload, 'data')) return payload.data as T;
    throw new ApiError(response.status, 'INVALID_RESPONSE', '服务响应格式异常，请重试。');
  }

  const error = isObject(payload) ? payload.error : undefined;
  if (isObject(error) && typeof error.code === 'string' && typeof error.message === 'string') {
    if (error.code === 'SESSION_REQUIRED') window.dispatchEvent(new Event('wte:session-required'));
    const details = Array.isArray(error.details) && error.details.every(isErrorDetail)
      ? error.details.map(({ path, code }) => ({ path, code }))
      : undefined;
    throw new ApiError(response.status, error.code, error.message, details);
  }
  throw new ApiError(response.status, 'HTTP_ERROR', `请求失败（HTTP ${response.status}），请重试。`);
}

let sessionInFlight: Promise<SessionResponseDTO> | undefined;

export function ensureSession(): Promise<SessionResponseDTO> {
  sessionInFlight ??= apiRequest<SessionResponseDTO>('/session', { method: 'POST', body: {} }).finally(() => {
    sessionInFlight = undefined;
  });
  return sessionInFlight;
}
