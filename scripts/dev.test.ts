import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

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
  const child = spawn('npm', ['run', 'dev'], { cwd: process.cwd(), stdio: 'ignore' });
  try {
    assert.equal(await waitForHealth('http://127.0.0.1:8787/health', 5000), true);
  } finally {
    child.kill('SIGTERM');
  }
});

test('root dev accepts browser-origin API requests', async () => {
  const child = spawn('npm', ['run', 'dev'], { cwd: process.cwd(), stdio: 'ignore' });
  try {
    assert.equal(await waitForHealth('http://127.0.0.1:8787/health', 5000), true);
    const response = await fetch('http://127.0.0.1:5173/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'http://localhost:5173', 'X-Vault-Request': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.test', password: 'wrongpass' }),
    });
    assert.equal(response.status, 401);
  } finally {
    child.kill('SIGTERM');
  }
});
