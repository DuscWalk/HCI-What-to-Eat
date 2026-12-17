import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AccountPage } from './AccountPage';

it('requires matching passwords before sending a login request', async () => {
  const account = { id: 'user-1', username: 'demo' };
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ data: account }));
  vi.stubGlobal('fetch', fetch);
  const onSuccess = vi.fn();
  render(<AccountPage initialMode="login" onBack={vi.fn()} onSuccess={onSuccess} />);

  fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'demo' } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'demo-pass' } });
  const confirmation = screen.getByLabelText('确认密码');
  fireEvent.change(confirmation, { target: { value: 'wrong-pass' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  expect(screen.getByRole('alert')).toHaveTextContent('两次输入的密码不一致。');
  expect(fetch).not.toHaveBeenCalled();

  fireEvent.change(confirmation, { target: { value: 'demo-pass' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(account));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/login', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ username: 'demo', password: 'demo-pass' }),
  }));
});
