// Runs `next dev` / `next start` on the PORT from this portal's .env files.
// Next reads .env files only after the server has bound its port, so `PORT` there is ignored without this.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require('@next/env');

const [command = 'dev', ...args] = process.argv.slice(2);
loadEnvConfig(process.cwd(), command === 'dev');

const port = process.env.PORT;
if (!port) {
  console.error('PORT is missing. Set it in .env.local.');
  process.exit(1);
}

const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), command, '-p', port, ...args], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
