/**
 * Runnable check for Lookon core helpers.
 * Run: node scripts/test-lookon.mjs
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'extensions/lookon');

const {
  buildPrompt,
  truncateBody,
  accumulateSseText,
  MAX_BODY_CHARS,
  chatOnce,
} = await import(pathToFileURL(join(ext, 'kimi-core.js')).href);

const { openaiChatOnce, accumulateOpenaiSse, normalizeChatMessages } = await import(
  pathToFileURL(join(ext, 'openai-core.js')).href
);
const { listProviders, providerById, shortProviderLabel } = await import(
  pathToFileURL(join(ext, 'providers.js')).href
);
const { contentHash, autoCacheKey } = await import(pathToFileURL(join(ext, 'auto-cache.js')).href);
const {
  buildQrUrl,
  raccoonOauthStart,
  raccoonOauthPoll,
  isIamConfirmRequired,
  RACCOON_APP_NAME,
} = await import(pathToFileURL(join(ext, 'raccoon-core.js')).href);

const {
  resolveDeviceAuthUrl,
  parseDeviceCodeResponse,
  parseDeviceTokenResponse,
  zenOauthStart,
  zenOauthPoll,
  zenOauthRefresh,
  ZEN_DEFAULT_MODEL,
} = await import(pathToFileURL(join(ext, 'zen-core.js')).href);

const {
  parseOauthStateResponse,
  parseOauthTokenPollResponse,
  workbuddyOauthStart,
  workbuddyOauthPoll,
  workbuddyOauthRefresh,
  WB_DEFAULT_MODEL,
} = await import(pathToFileURL(join(ext, 'workbuddy-core.js')).href);

const { renderMarkdownLite } = await import(
  pathToFileURL(join(ext, 'md-lite.js')).href
);
{
  const html = renderMarkdownLite('## Hi\n\n1. one\n2. **two**');
  assert.match(html, /<h2>/);
  assert.match(html, /<ol>/);
  assert.match(html, /<strong>two<\/strong>/);
}

assert.equal(truncateBody('abc'), 'abc');
{
  const raw = 'x'.repeat(MAX_BODY_CHARS + 10);
  const cut = truncateBody(raw);
  assert.notEqual(cut, raw);
  assert.ok(cut.startsWith('x'.repeat(32)));
  assert.ok(cut.length < raw.length + 64);
}
assert.match(buildPrompt({ title: 'T', text: 'Body', question: '__summarize__' }), /\u603b\u7ed3/);
assert.match(buildPrompt({ title: 'T', text: 'Body', question: '__keypoints__' }), /\u8981\u70b9/);
assert.match(buildPrompt({ title: 'T', text: 'Body', question: '__eli5__' }), /\u901a\u4fd7/);
assert.match(buildPrompt({ title: 'T', text: 'Body', question: '__page_interpret__' }), /\u9875\u9762\u89e3\u8bfb/);
assert.equal(normalizeChatMessages([{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }]).length, 2);
assert.equal(normalizeChatMessages([{ role: 'tool', content: 'x' }, { role: 'user', content: '' }]).length, 0);
assert.equal(shortProviderLabel(providerById('kilo')), 'Kilo 公共');
assert.equal(shortProviderLabel(providerById('pollinations')), '波利公共');
// 公共通道短标签必须标出「公共」，且不得出现「会员」字样（免 Key 公共服务 ≠ Kimi 会员）
assert.match(shortProviderLabel(providerById('kilo')), /公共/);
assert.match(shortProviderLabel(providerById('pollinations')), /公共/);
assert.ok(!/会员/.test(shortProviderLabel(providerById('kilo'))));
assert.ok(!/会员/.test(shortProviderLabel(providerById('pollinations'))));
assert.match(providerById('kilo').label, /\u516c\u5171\u901a\u9053|Kilo/);
assert.match(providerById('pollinations').label, /\u516c\u5171\u901a\u9053|Pollinations/);
assert.ok(!/\u4f1a\u5458/.test(providerById('kilo').label));
assert.ok(!/\u4f1a\u5458/.test(providerById('pollinations').label));

assert.equal(
  accumulateSseText('data: {"event":"cmpl","text":"A"}\n\ndata: {"event":"cmpl","text":"B"}\n'),
  'AB'
);
assert.equal(
  accumulateOpenaiSse(
    'data: {"choices":[{"delta":{"content":"A"}}]}\ndata: {"choices":[{"delta":{"content":"B"}}]}\ndata: [DONE]\n'
  ),
  'AB'
);
assert.equal(
  accumulateOpenaiSse(
    'data: {"choices":[{"delta":{"content":"X"}}]}\ndata:\ndata: {"choices":[{"delta":{"content":"Y"}}]}\ndata: [DONE]\n'
  ),
  'XY'
);
{
  const { extractChatAnswer } = await import(
    pathToFileURL(join(ext, 'openai-core.js')).href
  );
  assert.equal(
    extractChatAnswer({ choices: [{ message: { content: [{ type: 'text', text: 'PARTS' }] } }] }),
    'PARTS'
  );
  assert.equal(extractChatAnswer({ choices: [{ message: { content: 'PLAIN' } }] }), 'PLAIN');
}

const providers = listProviders();
assert.ok(providers.some((p) => p.id === 'kimi_web'));
assert.ok(providers.some((p) => p.id === 'kilo'));
assert.ok(providers.some((p) => p.id === 'pollinations'));
assert.ok(providers.some((p) => p.id === 'chrome_ai'));
assert.ok(providers.some((p) => p.id === 'raccoon'));
assert.ok(providers.some((p) => p.id === 'workbuddy'));
assert.ok(providers.some((p) => p.id === 'opencode_zen'));
assert.equal(providerById('raccoon').connectKind, 'wechat_qr');
assert.equal(providerById('kilo').connectKind, 'one_tap');
assert.equal(providerById('pollinations').connectKind, 'one_tap');
assert.equal(providerById('pollinations').apiKey, 'none');
assert.ok(!('apiKey' in (listProviders().find((p) => p.id === 'pollinations') || {})));
assert.equal(providerById('workbuddy').connectKind, 'browser_oauth');
assert.equal(providerById('workbuddy').defaultModel, WB_DEFAULT_MODEL);
assert.equal(providerById('chrome_ai').connectKind, 'chrome_ai');
assert.equal(providerById('opencode_zen').connectKind, 'device_oauth');
assert.equal(providerById('opencode_zen').defaultModel, ZEN_DEFAULT_MODEL);
assert.equal(
  parseOauthStateResponse({
    code: 0,
    data: { state: 'st1', authUrl: 'https://www.codebuddy.cn/login/?state=st1' },
  }).state,
  'st1'
);
assert.equal(parseOauthTokenPollResponse({ code: 11217 }).status, 'pending');
assert.equal(
  parseOauthTokenPollResponse({
    code: 0,
    data: { accessToken: 'wb-tok', refreshToken: 'wb-ref', expiresIn: 3600 },
  }).status,
  'ok'
);
{
  const noRef = await workbuddyOauthRefresh({ accessToken: 'a' });
  assert.equal(noRef.status, 'fail');
  assert.equal(noRef.error, 'no_refresh');
  const refreshed = await workbuddyOauthRefresh(
    { accessToken: 'old', refreshToken: 'wb-ref' },
    async () =>
      new Response(
        JSON.stringify({
          code: 0,
          data: { accessToken: 'new-tok', refreshToken: 'wb-ref2', expiresIn: 7200 },
        }),
        { status: 200 }
      )
  );
  assert.equal(refreshed.status, 'ok');
  assert.equal(refreshed.creds.accessToken, 'new-tok');
  assert.equal(refreshed.creds.refreshToken, 'wb-ref2');
}
{
  const noRef = await zenOauthRefresh({ accessToken: 'a' });
  assert.equal(noRef.status, 'fail');
  assert.equal(noRef.error, 'no_refresh');
  const refreshed = await zenOauthRefresh(
    { accessToken: 'old', refreshToken: 'zen-ref', email: 'a@b.c' },
    async () =>
      new Response(
        JSON.stringify({
          access_token: 'zen-new',
          refresh_token: 'zen-ref2',
          expires_in: 3600,
          email: 'a@b.c',
        }),
        { status: 200 }
      )
  );
  assert.equal(refreshed.status, 'ok');
  assert.equal(refreshed.creds.accessToken, 'zen-new');
}

assert.equal(
  resolveDeviceAuthUrl('/device'),
  'https://console.opencode.ai/device'
);
assert.equal(
  resolveDeviceAuthUrl('/console/device'),
  'https://opencode.ai/console/device'
);
const parsedCode = parseDeviceCodeResponse({
  device_code: 'dc-1',
  user_code: 'ABCD-EFGH',
  verification_uri: 'https://opencode.ai/console/device',
  interval: 5,
  expires_in: 600,
});
assert.equal(parsedCode.deviceCode, 'dc-1');
assert.equal(parsedCode.userCode, 'ABCD-EFGH');
assert.match(parsedCode.authUrl, /user_code=ABCD-EFGH/);
assert.equal(parseDeviceTokenResponse({ error: 'authorization_pending' }).status, 'pending');
assert.equal(parseDeviceTokenResponse({ error: 'slow_down' }).status, 'slow_down');
assert.equal(
  parseDeviceTokenResponse({ access_token: 'zen-tok', refresh_token: 'zen-ref', expires_in: 3600 })
    .status,
  'ok'
);

const url = buildQrUrl('/login/mp', 'qr-test');
assert.match(url, /xiaohuanxiong\.com\/login\/mp/);
assert.match(url, /code=qr-test/);
assert.match(url, new RegExp(encodeURIComponent(RACCOON_APP_NAME)));

assert.equal(isIamConfirmRequired(400, { code: 200901 }), true);
assert.equal(isIamConfirmRequired(200, { code: 0 }), false);

let calls = 0;
const fakeFetch = async (url, opts) => {
  calls += 1;
  const u = String(url);
  if (u.includes('/api/auth/token/refresh')) {
    return {
      ok: true,
      async json() {
        return { access_token: 'a1', refresh_token: 'r2' };
      },
    };
  }
  if (u.endsWith('/api/chat') && opts && opts.method === 'POST') {
    return {
      ok: true,
      async json() {
        return { id: 'chat_1' };
      },
    };
  }
  if (u.includes('/completion/stream')) {
    return {
      ok: true,
      async text() {
        return 'data: {"event":"cmpl","text":"KIMI_OK"}\n\n';
      },
    };
  }
  if (u.includes('/chat/completions')) {
    const wantStream = opts && opts.body && String(opts.body).includes('"stream":true');
    if (wantStream) {
      return {
        ok: true,
        status: 200,
        async text() {
          return 'data: {"choices":[{"delta":{"content":"WB"}}]}\n\ndata: [DONE]\n';
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ choices: [{ message: { content: 'KILO_OK' } }] });
      },
    };
  }
  if (u.includes('/auth/mp/qrcode') && !u.includes('/login') && opts.method === 'POST') {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          code: 'OK',
          data: { qrcode_code: 'qr-abc', scan_path: '/login/mp', expires_in: 120 },
        });
      },
    };
  }
  if (u.includes('/auth/mp/qrcode/login')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          code: 'OK',
          data: {
            status: 'success',
            access_token: 'acc-1',
            refresh_token: 'ref-1',
            office_identity: 'org1',
          },
        });
      },
    };
  }
  if (u.includes('/auth/device/code')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          device_code: 'dc-xyz',
          user_code: 'WXYZ-1234',
          verification_uri_complete: 'https://opencode.ai/console/device?user_code=WXYZ-1234',
          interval: 5,
          expires_in: 600,
        });
      },
    };
  }
  if (u.includes('/auth/device/token')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          access_token: 'zen-access',
          refresh_token: 'zen-refresh',
          expires_in: 3600,
          account_id: 'acc-zen',
        });
      },
    };
  }
  if (u.includes('/v2/plugin/auth/state')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          code: 0,
          data: {
            state: 'wb-state',
            authUrl: 'https://www.codebuddy.cn/login/?platform=CLI&state=wb-state',
          },
        });
      },
    };
  }
  if (u.includes('/v2/plugin/auth/token')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          code: 0,
          data: { accessToken: 'wb-access', refreshToken: 'wb-ref', expiresIn: 3600 },
        });
      },
    };
  }
  throw new Error('unexpected ' + u);
};

const out = await chatOnce({
  refreshToken: 'r1',
  title: 'Title',
  text: 'Body',
  question: '__summarize__',
  fetchImpl: fakeFetch,
});
assert.equal(out.answer, 'KIMI_OK');

const kilo = await openaiChatOnce({
  baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
  apiKey: 'anonymous',
  model: 'kilo-auto/free',
  title: 'Title',
  text: 'Body',
  question: '__summarize__',
  fetchImpl: fakeFetch,
});
assert.equal(kilo.answer, 'KILO_OK');

let capturedBody = '';
const msgFetch = async (_url, opts) => {
  capturedBody = String(opts && opts.body);
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({ choices: [{ message: { content: 'DIRECT_MSGS' } }] });
    },
  };
};
const direct = await openaiChatOnce({
  baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
  apiKey: 'anonymous',
  model: 'kilo-auto/free',
  messages: [
    { role: 'system', content: 'KEEP_SYSTEM' },
    { role: 'user', content: 'KEEP_USER' },
  ],
  fetchImpl: msgFetch,
});
assert.equal(direct.answer, 'DIRECT_MSGS');
assert.match(capturedBody, /KEEP_SYSTEM/);
assert.match(capturedBody, /KEEP_USER/);
assert.doesNotMatch(capturedBody, /\u8bf7\u603b\u7ed3/);

const started = await raccoonOauthStart(fakeFetch);
assert.equal(started.qrcodeCode, 'qr-abc');
assert.match(started.authUrl, /code=qr-abc/);

const polled = await raccoonOauthPoll(
  { qrcodeCode: 'qr-abc', expiresAt: Date.now() + 60_000 },
  fakeFetch
);
assert.equal(polled.status, 'ok');
assert.equal(polled.creds.accessToken, 'acc-1');
assert.equal(polled.creds.officeIdentity, 'org1');

const zenStarted = await zenOauthStart(fakeFetch);
assert.equal(zenStarted.deviceCode, 'dc-xyz');
assert.equal(zenStarted.userCode, 'WXYZ-1234');
assert.match(zenStarted.authUrl, /user_code=WXYZ-1234/);

const zenPolled = await zenOauthPoll(
  {
    deviceCode: 'dc-xyz',
    expiresAt: Date.now() + 60_000,
    intervalSecs: 1,
    lastPollAt: 0,
  },
  fakeFetch
);
assert.equal(zenPolled.status, 'ok');
assert.equal(zenPolled.creds.accessToken, 'zen-access');

const wbStarted = await workbuddyOauthStart(fakeFetch);
assert.equal(wbStarted.state, 'wb-state');
assert.match(wbStarted.authUrl, /codebuddy\.cn/);
const wbPolled = await workbuddyOauthPoll(
  { state: 'wb-state', expiresAt: Date.now() + 60_000 },
  fakeFetch
);
assert.equal(wbPolled.status, 'ok');
assert.equal(wbPolled.creds.accessToken, 'wb-access');

const wbChat = await openaiChatOnce({
  baseUrl: 'https://copilot.tencent.com/v2',
  apiKey: 'wb-access',
  model: 'deepseek-v4-flash',
  title: 'Title',
  text: 'Body',
  question: '__summarize__',
  stream: true,
  fetchImpl: fakeFetch,
});
assert.equal(wbChat.answer, 'WB');
assert.ok(calls >= 10);

// messages[] roles must survive to the wire (ASCII-safe)
{
  let body = '';
  const fetchImpl = async (_url, opts) => {
    body = String(opts && opts.body);
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ choices: [{ message: { content: 'OK-MSGS' } }] });
      },
    };
  };
  const res = await openaiChatOnce({
    baseUrl: 'https://example.test/v1',
    apiKey: 'anonymous',
    model: 'm',
    messages: [
      { role: 'system', content: 'SYS_ROLE' },
      { role: 'assistant', content: 'ASST_ROLE' },
      { role: 'user', content: 'USER_ROLE' },
    ],
    fetchImpl,
  });
  assert.equal(res.answer, 'OK-MSGS');
  const parsed = JSON.parse(body);
  assert.equal(parsed.messages.length, 3);
  assert.equal(parsed.messages[0].role, 'system');
  assert.equal(parsed.messages[1].role, 'assistant');
  assert.equal(parsed.messages[2].role, 'user');
  assert.equal(parsed.messages[0].content, 'SYS_ROLE');
}

{
  const a = contentHash('hello world article body');
  const b = contentHash('hello world article body');
  const c = contentHash('hello world article body changed');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(autoCacheKey(1, 'https://a.test/x', 'body'), `1|https://a.test/x|${contentHash('body')}`);
  assert.notEqual(
    autoCacheKey(1, 'https://a.test/x', 'body'),
    autoCacheKey(1, 'https://a.test/x', 'body2')
  );
}

console.log('ok test-lookon');
