import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AccountPage } from './AccountPage';

it('requires matching passwords before sending a register request', async () => {
  const account = { id: 'user-1', username: 'demo' };
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ data: account }, { status: 201 }));
  vi.stubGlobal('fetch', fetch);
  const onSuccess = vi.fn();
  render(<AccountPage initialMode="register" onBack={vi.fn()} onSuccess={onSuccess} />);

  fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'demo' } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'demo-pass' } });
  const confirmation = screen.getByLabelText('确认密码');
  fireEvent.change(confirmation, { target: { value: 'wrong-pass' } });
  fireEvent.click(screen.getByRole('button', { name: '注册' }));
  expect(screen.getByRole('alert')).toHaveTextContent('两次输入的密码不一致。');
  expect(fetch).not.toHaveBeenCalled();

  fireEvent.change(confirmation, { target: { value: 'demo-pass' } });
  fireEvent.click(screen.getByRole('button', { name: '注册' }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(account));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/register', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ username: 'demo', password: 'demo-pass' }),
  }));
});

it('submits a login request without password confirmation', async () => {
  const account = { id: 'user-1', username: 'demo' };
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ data: account }));
  vi.stubGlobal('fetch', fetch);
  const onSuccess = vi.fn();
  render(<AccountPage initialMode="login" onBack={vi.fn()} onSuccess={onSuccess} />);

  expect(screen.queryByLabelText('确认密码')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('账号'), { target: { value: 'demo' } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'demo-pass' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(account));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/auth/login', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ username: 'demo', password: 'demo-pass' }),
  }));
});
