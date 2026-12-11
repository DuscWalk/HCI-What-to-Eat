import 'dotenv/config';
import { z } from 'zod';
import { buildApp } from './app.js';

const config = z.object({
  DATABASE_URL: z.string().startsWith('file:'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

async function main(): Promise<void> {
  const result = config.safeParse(process.env);
  if (!result.success) {
    console.error('Invalid backend environment configuration.');
    process.exitCode = 1;
    return;
  }

  const env = result.data;
  const app = buildApp({
    databaseUrl: env.DATABASE_URL,
    allowedOrigins: env.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
    cookieSecure: env.COOKIE_SECURE === 'true',
  });

  try {
    const address = await app.listen({ host: env.HOST, port: env.PORT });
    console.log(`Backend listening at ${address}`);
  } catch {
    console.error('Backend startup failed.');
    await app.close();
    process.exitCode = 1;
    return;
  }

  const shutdown = () => {
    void app.close().catch(() => { process.exitCode = 1; });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void main();
