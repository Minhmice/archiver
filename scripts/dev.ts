import { spawn, type ChildProcess } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const serverEnv = { ...process.env, PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN ?? 'http://localhost:5173' };
const children: ChildProcess[] = [
  spawn(npm, ['run', 'dev:server'], { stdio: 'inherit', env: serverEnv }),
  spawn(npm, ['run', 'dev:web'], { stdio: 'inherit' }),
];
let stopping = false;

function stop(signal: NodeJS.Signals = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill(signal);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop(signal));
for (const child of children) {
  child.once('error', () => {
    if (!stopping) {
      stop();
      process.exitCode = 1;
    }
  });
  child.once('exit', code => {
    if (!stopping) {
      stop();
      process.exitCode = code ?? 1;
    }
  });
}
