import { apiRequest } from './http';

export type Account = { id: string; username: string };
export type AccountMode = 'login' | 'register';

export async function fetchAccount() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    return await apiRequest<Account | null>('/auth/me', { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export function authenticate(mode: AccountMode, username: string, password: string) {
  return apiRequest<Account>(`/auth/${mode}`, { method: 'POST', body: { username, password } });
}

export function endAccountSession() {
  return apiRequest('/auth/session', { method: 'DELETE' });
}
