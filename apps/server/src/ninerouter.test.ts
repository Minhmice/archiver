import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import {
  NineRouterClient,
  classifyProviderError,
  ProviderError,
  CHAT_MODEL,
  IMAGE_MODEL,
  DEFAULT_NINEROUTER_URL,
} from './ai/ninerouter.js';
import {
  prepareAttachedImage,
  AssetAuthorizationError,
  ImageValidationError,
  inspectImage,
  imageDataUri,
} from './ai/image-input.js';

async function makePng(width = 32, height = 32, color = '#ff00aa'): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

test('NineRouterClient enforces config and never leaks secret', async () => {
  assert.throws(
    () => new NineRouterClient({ env: {} }),
    (err: unknown) => err instanceof ProviderError && err.kind === 'config',
  );

  assert.throws(
    () => new NineRouterClient({ apiKey: 'secret-key', baseUrl: 'ftp://invalid-url' }),
    (err: unknown) => err instanceof ProviderError && err.kind === 'config',
  );

  const secret = 'super-secret-key-12345';
  let capturedAuth: string | null = null;

  const mockFetch: typeof fetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    capturedAuth = headers.get('authorization');
    return new Response(
      JSON.stringify({
        id: 'chat-1',
        model: 'ag/gemini-3.8-flash',
        choices: [
          {
            message: { role: 'assistant', content: 'Hello' },
            finish_reason: 'stop',
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const client = new NineRouterClient({
    apiKey: secret,
    fetch: mockFetch,
  });

  const res = await client.chat({
    messages: [{ role: 'user', content: 'Hi' }],
  });

  assert.equal(capturedAuth, `Bearer ${secret}`);
  assert.equal(res.content, 'Hello');
  assert.equal(res.requestedModel, CHAT_MODEL);
  assert.equal(res.returnedModel, 'ag/gemini-3.8-flash');
  // Result never exposes auth headers or key
  assert.equal('authorization' in (res as unknown as Record<string, unknown>), false);
  assert.equal(JSON.stringify(res).includes(secret), false);
});

test('NineRouterClient scrubs secret from error messages', async () => {
  const secret = 'leaked-token-xyz';
  const mockFetch: typeof fetch = async () => {
    return new Response(
      JSON.stringify({
        error: { message: `Internal failure with token ${secret} in trace.` },
      }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );
  };

  const client = new NineRouterClient({
    apiKey: secret,
    fetch: mockFetch,
  });

  await assert.rejects(
    async () => client.chat({ messages: [{ role: 'user', content: 'Hi' }] }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.kind, 'provider_5xx');
      assert.equal(err.retryable, true);
      assert.equal(err.message.includes(secret), false);
      assert.ok(err.message.includes('***'));
      return true;
    },
  );
});

test('NineRouterClient chat handles tool calls and malformed JSON', async () => {
  const toolCallPayload = {
    id: 'call_abc123',
    type: 'function',
    function: {
      name: 'generate_sketch',
      arguments: '{"prompt":"cyberpunk cat"}',
    },
  };

  const mockFetch: typeof fetch = async () => {
    return new Response(
      JSON.stringify({
        id: 'req-tools-99',
        model: 'ag/gemini-3.8-flash',
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [toolCallPayload],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 42, completion_tokens: 15, total_tokens: 57 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const client = new NineRouterClient({
    apiKey: 'dummy',
    fetch: mockFetch,
  });

  const res = await client.chat({
    messages: [{ role: 'user', content: 'Draw a cat' }],
    tools: [
      {
        type: 'function',
        function: {
          name: 'generate_sketch',
          parameters: { type: 'object' },
        },
      },
    ],
  });

  assert.equal(res.toolCalls.length, 1);
  assert.equal(res.toolCalls[0].function.name, 'generate_sketch');
  assert.equal(res.toolCalls[0].function.arguments, '{"prompt":"cyberpunk cat"}');
  assert.equal(res.finishReason, 'tool_calls');
  assert.equal(res.usage?.totalTokens, 57);

  // Malformed JSON response
  const badJsonClient = new NineRouterClient({
    apiKey: 'dummy',
    fetch: async () => new Response('not json at all <HTML>', { status: 200 }),
  });

  await assert.rejects(
    async () => badJsonClient.chat({ messages: [{ role: 'user', content: 'hi' }] }),
    (err: unknown) => err instanceof ProviderError && err.kind === 'provider_5xx',
  );
});

test('NineRouterClient image generation supports b64_json, url, and binary response formats', async () => {
  const pngBytes = await makePng(64, 64, '#00ff88');
  const b64 = pngBytes.toString('base64');

  // 1. b64_json format
  const b64Fetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    assert.equal(body.model, IMAGE_MODEL);
    assert.equal(body.response_format, 'b64_json');
    return new Response(
      JSON.stringify({
        id: 'img-b64-1',
        model: IMAGE_MODEL,
        data: [{ b64_json: `data:image/png;base64,${b64}` }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const b64Client = new NineRouterClient({ apiKey: 'k', fetch: b64Fetch });
  const b64Result = await b64Client.generateImage({
    prompt: 'A vibrant watercolor portrait',
    response_format: 'b64_json',
  });

  assert.equal(b64Result.length, 1);
  assert.equal(b64Result[0].source, 'b64_json');
  assert.equal(b64Result[0].mimeType, 'image/png');
  assert.equal(b64Result[0].width, 64);
  assert.equal(b64Result[0].height, 64);
  assert.equal(b64Result[0].requestedModel, IMAGE_MODEL);

  // 2. url format
  const urlFetch: typeof fetch = async (url) => {
    if (String(url).endsWith('/images/generations')) {
      return new Response(
        JSON.stringify({
          id: 'img-url-1',
          data: [{ url: 'https://cdn.example.com/generated.png' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (String(url) === 'https://cdn.example.com/generated.png') {
      return new Response(pngBytes, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }
    return new Response('not found', { status: 404 });
  };

  const urlClient = new NineRouterClient({ apiKey: 'k', fetch: urlFetch });
  const urlResult = await urlClient.generateImage({
    prompt: 'A forest in autumn',
    response_format: 'url',
  });
  assert.equal(urlResult.length, 1);
  assert.equal(urlResult[0].source, 'url');
  assert.equal(urlResult[0].width, 64);

  // 3. direct binary format
  const binaryFetch: typeof fetch = async () => {
    return new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/png', 'x-request-id': 'req-bin-123' },
    });
  };

  const binClient = new NineRouterClient({ apiKey: 'k', fetch: binaryFetch });
  const binResult = await binClient.generateImage({
    prompt: 'A mountain peak',
    response_format: 'binary',
  });
  assert.equal(binResult.length, 1);
  assert.equal(binResult[0].source, 'binary');
  assert.equal(binResult[0].requestId, 'req-bin-123');
  assert.equal(binResult[0].width, 64);
});

test('NineRouterClient image generation rejects non-image or empty data', async () => {
  const badClient = new NineRouterClient({
    apiKey: 'k',
    fetch: async () =>
      new Response(JSON.stringify({ data: [{ url: 'https://cdn.example.com/test.html' }] }), {
        headers: { 'content-type': 'application/json' },
      }),
  });

  const badUrlClient = new NineRouterClient({
    apiKey: 'k',
    fetch: async (url) => {
      if (String(url).endsWith('/images/generations')) {
        return new Response(JSON.stringify({ data: [{ url: 'https://cdn.example.com/test.html' }] }));
      }
      return new Response('<html>not an image</html>', {
        headers: { 'content-type': 'text/html' },
      });
    },
  });

  await assert.rejects(
    async () => badUrlClient.generateImage({ prompt: 'test' }),
    (err: unknown) => err instanceof ImageValidationError || (err instanceof ProviderError && err.kind === 'invalid_image'),
  );
});

test('classifyProviderError maps HTTP status codes and reference failures correctly', async () => {
  const mockWithStatus = (status: number, errorPayload: Record<string, unknown>, hadRef = false) => {
    return new NineRouterClient({
      apiKey: 'k',
      fetch: async () =>
        new Response(JSON.stringify(errorPayload), {
          status,
          headers: { 'content-type': 'application/json', 'x-request-id': `err-${status}` },
        }),
    });
  };

  // 401 Auth
  await assert.rejects(
    () => mockWithStatus(401, { error: 'invalid_api_key' }).chat({ messages: [{ role: 'user', content: 'x' }] }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.kind, 'auth');
      assert.equal(err.retryable, false);
      return true;
    },
  );

  // 429 Rate limit
  await assert.rejects(
    () => mockWithStatus(429, { error: 'quota exceeded' }).chat({ messages: [{ role: 'user', content: 'x' }] }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.kind, 'rate_limited');
      assert.equal(err.retryable, true);
      return true;
    },
  );

  // 503 Provider 5xx
  await assert.rejects(
    () => mockWithStatus(503, { error: 'Service Unavailable' }).chat({ messages: [{ role: 'user', content: 'x' }] }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.kind, 'provider_5xx');
      assert.equal(err.retryable, true);
      return true;
    },
  );

  // 400 with reference images -> unsupported_reference (blocked, not retried)
  const clientWithRef = mockWithStatus(400, { error: 'Model does not support image edit input' });
  await assert.rejects(
    () =>
      clientWithRef.generateImage({
        prompt: 'Make it snowy',
        references: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='],
      }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderError);
      assert.equal(err.kind, 'unsupported_reference');
      assert.equal(err.retryable, false);
      return true;
    },
  );
});

test('prepareAttachedImage enforces task allowlist, actor permissions and lineage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ninerouter-image-test-'));
  const mediaRoot = join(dir, 'media');
  mkdirSync(mediaRoot, { recursive: true });

  const db = new Database(join(dir, 'test.sqlite'));

  // Setup minimal tables for auth and task allowlist verification
  db.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY);
    CREATE TABLE users (id TEXT PRIMARY KEY, role TEXT NOT NULL);
    CREATE TABLE project_members (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY(project_id, user_id));
    CREATE TABLE assets (id TEXT PRIMARY KEY, project_id TEXT NOT NULL);
    CREATE TABLE asset_variants (id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, variant TEXT NOT NULL, path TEXT NOT NULL);
    CREATE TABLE assistant_tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, requested_by TEXT NOT NULL, attached_asset_ids TEXT NOT NULL);
    CREATE TABLE preview_outputs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, task_id TEXT NOT NULL, path TEXT NOT NULL, saved_asset_id TEXT);
  `);

  const pid = 'proj-1';
  const ownerId = 'user-owner';
  const designerId = 'user-designer';
  const clientId = 'user-client';
  const leadId = 'user-lead';

  db.prepare('INSERT INTO projects VALUES (?)').run(pid);
  db.prepare('INSERT INTO users VALUES (?, ?), (?, ?), (?, ?), (?, ?)').run(
    ownerId, 'designer',
    designerId, 'designer',
    clientId, 'client',
    leadId, 'lead',
  );
  db.prepare('INSERT INTO project_members VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?), (?, ?, ?)').run(
    pid, ownerId, 'designer',
    pid, designerId, 'designer',
    pid, clientId, 'client',
    pid, leadId, 'lead',
  );

  // Create real test images in media directory
  const validPng = await makePng(100, 100, '#112233');
  const attachedPath = 'aa/attached.png';
  const previewPath = 'bb/preview.png';
  mkdirSync(join(mediaRoot, 'aa'), { recursive: true });
  mkdirSync(join(mediaRoot, 'bb'), { recursive: true });
  writeFileSync(join(mediaRoot, attachedPath), validPng);
  writeFileSync(join(mediaRoot, previewPath), validPng);

  const attachedAssetId = 'asset-attached-1';
  const unattachedAssetId = 'asset-unattached-2';
  const sameTaskPreviewId = 'preview-task1-1';
  const otherTaskPreviewId = 'preview-task2-1';

  db.prepare('INSERT INTO assets VALUES (?, ?), (?, ?)').run(attachedAssetId, pid, unattachedAssetId, pid);
  db.prepare("INSERT INTO asset_variants VALUES ('v1', ?, 'display', ?), ('v2', ?, 'display', ?)").run(
    attachedAssetId, attachedPath,
    unattachedAssetId, attachedPath,
  );

  const taskId = 'task-1';
  db.prepare('INSERT INTO assistant_tasks VALUES (?, ?, ?, ?)').run(
    taskId,
    pid,
    ownerId,
    JSON.stringify([attachedAssetId]),
  );

  db.prepare('INSERT INTO preview_outputs VALUES (?, ?, ?, ?, NULL), (?, ?, ?, ?, NULL)').run(
    sameTaskPreviewId, pid, taskId, previewPath,
    otherTaskPreviewId, pid, 'other-task', previewPath,
  );

  try {
    // 1. Attached asset succeeds for owner
    const preparedAttached = await prepareAttachedImage(db, mediaRoot, taskId, attachedAssetId, {
      actor: { id: ownerId, role: 'designer' },
    });
    assert.equal(preparedAttached.assetId, attachedAssetId);
    assert.equal(preparedAttached.source, 'attached');
    assert.equal(preparedAttached.width, 100);

    // 2. Same-task output succeeds for Lead
    const preparedPreview = await prepareAttachedImage(db, mediaRoot, taskId, sameTaskPreviewId, {
      actor: { id: leadId, role: 'lead' },
    });
    assert.equal(preparedPreview.assetId, sameTaskPreviewId);
    assert.equal(preparedPreview.source, 'task_output');

    // 3. Unattached asset throws AssetAuthorizationError
    await assert.rejects(
      async () => prepareAttachedImage(db, mediaRoot, taskId, unattachedAssetId),
      (err: unknown) => {
        assert.ok(err instanceof AssetAuthorizationError);
        assert.equal(err.assetId, unattachedAssetId);
        assert.equal(err.taskId, taskId);
        return true;
      },
    );

    // 4. Output of another task throws AssetAuthorizationError
    await assert.rejects(
      async () => prepareAttachedImage(db, mediaRoot, taskId, otherTaskPreviewId),
      (err: unknown) => err instanceof AssetAuthorizationError,
    );

    // 5. Client actor is rejected even if asset is attached
    await assert.rejects(
      async () =>
        prepareAttachedImage(db, mediaRoot, taskId, attachedAssetId, {
          actor: { id: clientId, role: 'client' },
        }),
      (err: unknown) => err instanceof AssetAuthorizationError,
    );

    // 6. Path escaping media root throws ImageValidationError
    db.prepare('UPDATE asset_variants SET path=? WHERE asset_id=?').run('../../escaped.png', attachedAssetId);
    await assert.rejects(
      async () => prepareAttachedImage(db, mediaRoot, taskId, attachedAssetId),
      (err: unknown) => err instanceof ImageValidationError,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
