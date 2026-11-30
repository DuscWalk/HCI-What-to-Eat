import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

// Prisma 6's first-time SQLite creation needs info-level engine output.
// Only normalize the CLI child; do not change the user's global environment.
const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const child = spawn(process.execPath, [cli, 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, RUST_LOG: 'info' },
});
child.once('error', () => {
  console.error('Unable to start the Prisma migration CLI.');
  process.exitCode = 1;
});
child.once('exit', (code) => { process.exitCode = code ?? 1; });
