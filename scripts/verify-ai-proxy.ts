import assert from 'node:assert/strict';
import { createServer as createHttpServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer as createViteServer } from 'vite';
import apiHandler from '../api/ai/index';
import statusHandler from '../api/ai/status';
import { trybeAiProxy } from '../server/aiProxy';

const providerCalls: { url: string; authorization: string | null; body: Record<string, unknown> }[] = [];
let failGrok = false;

const originalEnv = new Map<string, string | undefined>();
const testEnv: Record<string, string> = {
  GROK_API_KEY: 'ci-test-grok-key',
  GROK_MODEL: 'ci-test-grok-model',
  GROQ_API_KEY: 'ci-test-groq-key',
  GROQ_MODEL: 'ci-test-groq-model',
  GEMINI_API_KEY: '',
  GEMINI_MODEL: '',
};

for (const [key, value] of Object.entries(testEnv)) {
  originalEnv.set(key, process.env[key]);
  process.env[key] = value;
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  const headers = new Headers(init?.headers);
  const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
  providerCalls.push({ url, authorization: headers.get('authorization'), body });

  if (url.includes('api.x.ai') && failGrok) {
    return new Response('mock Grok error', { status: 503 });
  }

  return new Response(
    JSON.stringify({ choices: [{ message: { content: '{"reply":"mock response"}' } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
};

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
}

function requestJson(port: number, path: string, method: string, payload?: unknown) {
  return new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method, headers: { 'Content-Type': 'application/json' } },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          try {
            resolve({
              status: res.statusCode ?? 0,
              body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>,
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(JSON.stringify(payload));
    req.end();
  });
}

function serverlessHandler(req: IncomingMessage, res: ServerResponse) {
  if (req.url === '/status') {
    void statusHandler(req, res);
    return;
  }
  void apiHandler(req, res);
}

async function main() {
  let vite: Awaited<ReturnType<typeof createViteServer>> | undefined;
  let localServer: Server | undefined;
  let apiServer: Server | undefined;

  try {
    vite = await createViteServer({
      configFile: false,
      plugins: [trybeAiProxy()],
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true },
    });
    localServer = createHttpServer(vite.middlewares);
    apiServer = createHttpServer(serverlessHandler);
    const [localPort, apiPort] = await Promise.all([listen(localServer), listen(apiServer)]);

    const localStatus = await requestJson(localPort, '/api/ai/status', 'GET');
    assert.deepEqual(localStatus.body, { available: true, provider: 'grok' });

    providerCalls.length = 0;
    const apiStatus = await requestJson(apiPort, '/status', 'GET');
    assert.deepEqual(apiStatus.body, { available: true, provider: 'grok' });

    const payload = {
      system: 'Return JSON.',
      prompt: 'Test provider connection.',
      messages: [{ role: 'user', content: 'Earlier question' }],
    };
    const successfulResponse = await requestJson(apiPort, '/', 'POST', payload);
    assert.equal(successfulResponse.status, 200);
    assert.equal(successfulResponse.body.text, '{"reply":"mock response"}');
    assert.equal(providerCalls[0]?.url, 'https://api.x.ai/v1/chat/completions');
    assert.equal(providerCalls[0]?.authorization, 'Bearer ci-test-grok-key');
    assert.equal(providerCalls[0]?.body.model, 'ci-test-grok-model');
    assert.equal(providerCalls[0]?.body.max_completion_tokens, 2000);

    providerCalls.length = 0;
    failGrok = true;
    const fallbackResponse = await requestJson(localPort, '/api/ai', 'POST', payload);
    assert.equal(fallbackResponse.status, 200);
    assert.equal(fallbackResponse.body.text, '{"reply":"mock response"}');
    assert.deepEqual(
      providerCalls.map(call => call.url),
      ['https://api.x.ai/v1/chat/completions', 'https://api.groq.com/openai/v1/chat/completions'],
    );
    assert.equal(providerCalls[1]?.authorization, 'Bearer ci-test-groq-key');

    providerCalls.length = 0;
    const invalidResponse = await requestJson(apiPort, '/', 'POST', { system: 'Return JSON.', prompt: '' });
    assert.equal(invalidResponse.status, 400);
    assert.equal(providerCalls.length, 0);

    console.log('AI proxy checks passed: status, Grok request, Groq fallback, and input validation.');
  } finally {
    if (localServer?.listening) await close(localServer);
    if (apiServer?.listening) await close(apiServer);
    await vite?.close();
    globalThis.fetch = originalFetch;
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

main().catch(error => {
  console.error('AI proxy verification failed:', error);
  process.exitCode = 1;
});
