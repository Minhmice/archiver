import assert from 'node:assert/strict';
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { test } from 'node:test';

const isWin = process.platform === 'win32';
function spawnNpm(args: string[], options: { cwd?: string; stdio?: 'inherit' | 'ignore' | 'pipe' }) {
  if (isWin) return spawn(`npm.cmd ${args.join(' ')}`, { ...options, shell: true });
  return spawn('npm', args, options);
}
function killTree(child: ChildProcess) {
  if (isWin && child.pid) {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      child.kill('SIGTERM');
    }
  } else {
    child.kill('SIGTERM');
  }
}

async function waitForHealth(url: string, timeoutMs: number) {
  // Real child-process/network startup is the behavior under test; fake timers cannot drive it.
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // Service is still starting.
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return false;
}

test('root dev starts API needed by Vite proxy', async () => {
  const child = spawnNpm(['run', 'dev'], { cwd: process.cwd(), stdio: 'ignore' });
  try {
    assert.equal(await waitForHealth('http://127.0.0.1:8787/health', 10000), true);
  } finally {
    killTree(child);
  }
});

test('root dev accepts browser-origin API requests', async () => {
  const child = spawnNpm(['run', 'dev'], { cwd: process.cwd(), stdio: 'ignore' });
  try {
    assert.equal(await waitForHealth('http://127.0.0.1:8787/health', 5000), true);
    const response = await fetch('http://127.0.0.1:5173/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://localhost:5173', 'X-Vault-Request': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.test', password: 'wrongpass' }),
    });
    assert.equal(response.status, 401);
  } finally {
    killTree(child);
  }
});
