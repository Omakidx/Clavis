/**
 * PREVIEW-ONLY network stand-in. Replaces `fetch` for the two hosts the extension talks to:
 *  - api.groq.com: the model list and chat completions (explanations, chat) with canned answers;
 *  - the Clavis API (sign-in, account usage, sync, PDF storage) as a signed-in account.
 * Everything else goes to the real fetch. Behaviour is chosen by the `ai=` / `api=` / `signin=`
 * query parameters (see preview/env.ts).
 */
import { CLAVIS_API_ORIGIN_DEFAULT } from '../../lib/config/constants';
import { LIMITS } from '../../shared/api-contract/limits';
import { scenario } from '../env';
import { samplePdfs } from '../sample-pdf';
import { answerChat, answerExplain } from './canned';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
const empty = (status = 204): Response => new Response(null, { status });
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const PREVIEW_USER = {
  id: '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  email: 'awwalm513@gmail.com',
  displayName: 'Muhammed Awwal',
  createdAt: Date.now() - 1000 * 60 * 60 * 24 * 40,
};

const MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'whisper-large-v3',
].map((id) => ({
  id,
  object: 'model',
  owned_by: id.startsWith('openai') ? 'OpenAI' : 'Groq',
  active: true,
  context_window: 131072,
}));

function groqError(
  status: number,
  message: string,
  type: string,
  headers: Record<string, string> = {},
) {
  return json({ error: { message, type, code: type } }, status, headers);
}

async function groq(url: URL, init: RequestInit): Promise<Response> {
  if (scenario.ai === 'offline') throw new TypeError('Failed to fetch');
  if (url.pathname.endsWith('/models')) {
    if (scenario.key === 'invalid' || scenario.ai === 'badkey') {
      return groqError(401, 'Invalid API Key', 'invalid_api_key');
    }
    if (scenario.ai === 'forbidden') return groqError(403, 'Forbidden', 'permission_error');
    return json({ object: 'list', data: MODELS });
  }
  // chat completions
  if (scenario.ai === 'stall') await new Promise(() => undefined);
  if (scenario.ai === 'slow') await wait(9000);
  else await wait(450);
  if (scenario.ai === 'badkey') return groqError(401, 'Invalid API Key', 'invalid_api_key');
  if (scenario.ai === 'ratelimit') {
    return groqError(429, 'Rate limit reached', 'tokens', { 'Retry-After': '20' });
  }
  if (scenario.ai === 'forbidden') return groqError(403, 'Forbidden', 'permission_error');
  if (scenario.ai === 'badjson') {
    return json({ choices: [{ message: { content: 'not json at all' }, finish_reason: 'stop' }] });
  }
  if (scenario.ai === 'empty') {
    return json({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
  }
  const body = JSON.parse(String(init.body ?? '{}')) as {
    model?: string;
    messages: { role: string; content: string }[];
    response_format?: { type: string; json_schema?: { name: string } };
  };
  const schemaName = body.response_format?.json_schema?.name;
  const content =
    body.response_format === undefined
      ? answerChat(body.messages)
      : JSON.stringify(answerExplain(schemaName?.replace(/^clavis_/, '') ?? 'core', body.messages));
  return json({
    id: 'chatcmpl-preview',
    model: body.model ?? 'openai/gpt-oss-20b',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 420, completion_tokens: 180, total_tokens: 600 },
  });
}

let seq = 100;
const hex = (n: number) =>
  Array.from(
    { length: n },
    () => 'abcdefghijklmnopqrstuvwxyz0123456789_-'[Math.floor(Math.random() * 38)],
  ).join('');

function tokenPair() {
  return {
    accessToken: `preview-access-${hex(12)}`,
    accessTokenExpiresAt: Date.now() + 15 * 60 * 1000,
    refreshToken: `crt_${hex(43)}`,
    refreshTokenExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    user: PREVIEW_USER,
  };
}

/** Bytes the account "stores", by fingerprint (seeded with the stored sample document). */
export const accountFiles = new Map<string, { bytes: Uint8Array; title: string }>();

async function clavis(url: URL, init: RequestInit): Promise<Response> {
  if (scenario.api === 'offline') throw new TypeError('Failed to fetch');
  if (scenario.api === 'slow') await wait(5000);
  const method = (init.method ?? 'GET').toUpperCase();
  const path = url.pathname;

  if (method === 'POST' && path === '/v1/auth/extension/google') {
    await wait(300);
    if (scenario.signin === 'unverified') {
      return json({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' } }, 403);
    }
    return json(tokenPair());
  }
  if (method === 'POST' && path === '/v1/auth/extension/refresh') return json(tokenPair());
  if (
    method === 'POST' &&
    (path === '/v1/auth/extension/logout' || path === '/v1/account/logout-all')
  ) {
    return empty();
  }
  if (method === 'GET' && path === '/v1/account') {
    return json({
      user: PREVIEW_USER,
      usage: {
        storageUsedBytes:
          [...accountFiles.values()].reduce((n, f) => n + f.bytes.length, 0) + 3_400_000,
        storageQuotaBytes: LIMITS.quotaBytes,
        words: 15,
        documents: 4,
      },
    });
  }
  if (method === 'POST' && path === '/v1/sync/push') {
    const { changes } = JSON.parse(String(init.body)) as { changes: unknown[] };
    return json({
      results: changes.map((_, index) => ({ index, status: 'applied', seq: String(++seq) })),
      serverTime: Date.now(),
    });
  }
  if (method === 'GET' && path === '/v1/sync/pull') {
    return json({ changes: [], nextCursor: String(seq), hasMore: false });
  }
  const file = /^\/v1\/documents\/([0-9a-f]{64})\/file$/.exec(path);
  if (file) {
    const fp = file[1]!;
    await wait(500);
    if (method === 'GET') {
      const stored = accountFiles.get(fp);
      return stored === undefined
        ? json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
        : new Response(stored.bytes as BufferSource, {
            headers: { 'Content-Type': 'application/pdf' },
          });
    }
    if (method === 'PUT') {
      const blob = init.body as Blob;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      accountFiles.set(fp, { bytes, title: 'Uploaded document' });
      return json({
        document: {
          fingerprint: fp,
          title: 'Uploaded document',
          pageCount: 1,
          lastPage: 1,
          pageOffset: 0,
          fileBytes: bytes.length,
          clientModifiedAt: Date.now(),
          highlightCount: 0,
          storage: { state: 'stored', bytes: bytes.length, storedAt: Date.now() },
        },
      });
    }
    if (method === 'DELETE') {
      accountFiles.delete(fp);
      return empty();
    }
  }
  return json({ error: { code: 'NOT_FOUND', message: 'Not found in the preview' } }, 404);
}

export async function installNetwork(): Promise<void> {
  const real = globalThis.fetch.bind(globalThis);
  const pdfs = await samplePdfs();
  accountFiles.set(pdfs.maps.fingerprint, { bytes: pdfs.maps.bytes, title: pdfs.maps.title });
  const clavisOrigin = new URL(CLAVIS_API_ORIGIN_DEFAULT).origin;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input), location.href);
    const merged: RequestInit = request ? { method: request.method, ...init } : init;
    if (url.hostname === 'api.groq.com') return groq(url, merged);
    if (url.origin === clavisOrigin) return clavis(url, merged);
    return real(input, init);
  }) as typeof fetch;
}
