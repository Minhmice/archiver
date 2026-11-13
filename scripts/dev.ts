import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

const isWin = process.platform === 'win32';
function spawnNpm(args: string[], options: { stdio?: 'inherit' | 'ignore' | 'pipe'; env?: NodeJS.ProcessEnv }) {
  if (isWin) return spawn(`npm.cmd ${args.join(' ')}`, { ...options, shell: true });
  return spawn('npm', args, options);
}
const rootDir = process.cwd();
const serverEnv = {
  ...process.env,
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN ?? 'http://localhost:5173',
  DATABASE_PATH: process.env.DATABASE_PATH ?? resolve(rootDir, 'data/archiver.sqlite'),
  MEDIA_DIR: process.env.MEDIA_DIR ?? resolve(rootDir, 'data/media'),
};
const children: ChildProcess[] = [
  spawnNpm(['run', 'dev:server'], { stdio: 'inherit', env: serverEnv }),
  spawnNpm(['run', 'dev:web'], { stdio: 'inherit' }),
];
let stopping = false;

function stop(signal: NodeJS.Signals = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (isWin && child.pid) {
      try {
        execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      } catch {
        child.kill(signal);
      }
    } else {
      child.kill(signal);
    }
  }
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
