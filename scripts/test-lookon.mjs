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
  promptFromMessages,
  consumeSseBuffer,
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
assert.equal(shortProviderLabel(providerById('kilo')), 'Kilo ' + String.fromCharCode(0x516c, 0x5171));
assert.equal(shortProviderLabel(providerById('pollinations')), String.fromCharCode(0x6ce2, 0x5229, 0x516c, 0x5171));
assert.match(providerById('kilo').label, /\u516c\u5171\u901a\u9053|Kilo/);
assert.match(providerById('pollinations').label, /\u516c\u5171\u901a\u9053|Pollinations/);
assert.ok(!/\u4f1a\u5458/.test(providerById('kilo').label));
assert.ok(!/\u4f1a\u5458/.test(providerById('pollinations').label));

assert.equal(
  accumulateSseText('data: {"event":"cmpl","text":"A"}\n\ndata: {"event":"cmpl","text":"B"}\n'),
  'AB'
);
{
  const p = promptFromMessages([
    { role: 'system', content: 'SYS' },
    { role: 'user', content: '���⣺T\n\n���ģ�\nBODY' },
  ]);
  assert.match(p, /^SYS\n\n/);
  assert.match(p, /���ģ�\nBODY/);
  assert.ok(!/���ܽ���������/.test(p));
  const step = consumeSseBuffer('data: {"event":"cmpl","text":"Hi"}\ndata: [DONE]\n');
  assert.equal(step.text, 'Hi');
  assert.equal(step.done, true);
}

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
assert.ok(!providers.some((p) => p.id === 'chrome_ai'), 'Gemini 本机方案已下线');
assert.ok(providers.some((p) => p.id === 'raccoon'));
assert.ok(providers.some((p) => p.id === 'workbuddy'));
assert.ok(!providers.some((p) => p.id === 'loomy'));
assert.ok(providers.some((p) => p.id === 'opencode_zen'));
assert.equal(providerById('raccoon').connectKind, 'wechat_qr');
assert.equal(providerById('raccoon').shortLabel, '商汤');
assert.ok(!providerById('pollinations').models.some((m) => m.id === 'openai'));
assert.equal(providerById('kilo').connectKind, 'one_tap');
assert.equal(providerById('pollinations').connectKind, 'one_tap');
assert.equal(providerById('pollinations').apiKey, 'none');
assert.ok(!('apiKey' in (listProviders().find((p) => p.id === 'pollinations') || {})));
assert.equal(providerById('workbuddy').connectKind, 'browser_oauth');
assert.equal(providerById('workbuddy').defaultModel, WB_DEFAULT_MODEL);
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
  if (u.includes('account.xfinfr.com/login/phone/sendMsgCode')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ code: '000000', data: { msgid: 'msg-1' } });
      },
    };
  }
  if (u.includes('account.xfinfr.com/login/phone/checkCode')) {
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          code: '000000',
          data: { session: 'sess-1', userid: 'u1' },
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

{
  const deltas = [];
  const outMsg = await chatOnce({
    refreshToken: 'r1',
    messages: [
      { role: 'system', content: '�������' },
      { role: 'user', content: '���⣺X\n\n���ģ�\nY' },
    ],
    onDelta: (t) => deltas.push(t),
    fetchImpl: fakeFetch,
  });
  assert.equal(outMsg.answer, 'KIMI_OK');
  // �� ReadableStream ʱ������ text()����ǿ�� delta������Ӧ���ո�
  if (deltas.length) assert.equal(deltas[deltas.length - 1], 'KIMI_OK');
}

{
  const hangStreamBody = (signal) => ({
    getReader() {
      return {
        read() {
          return new Promise((_, reject) => {
            const fail = () => {
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (signal) {
              if (signal.aborted) return fail();
              signal.addEventListener('abort', fail, { once: true });
            }
          });
        },
        releaseLock() {},
      };
    },
  });

  // 非流式：fetch 忽略 abort 时，外层 Promise.race 仍须在 timeoutMs 内失败
  const ignoreAbortFetch = () => new Promise(() => {});
  let jsonHangTimedOut = false;
  try {
    await openaiChatOnce({
      baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
      apiKey: 'anonymous',
      model: 'kilo-auto/free',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      timeoutMs: 60,
      fetchImpl: ignoreAbortFetch,
    });
  } catch (e) {
    jsonHangTimedOut = !!(
      e &&
      (e.code === 'openai_chat_timeout' || /timeout/i.test(String(e.message)))
    );
  }
  assert.equal(jsonHangTimedOut, true);

  // 建连后 SSE 永不吐首包：abort 必须打断 reader.read（过目站「等待首包」卡死根因）
  const hangOpenaiFetch = async (_url, opts) => ({
    ok: true,
    status: 200,
    body: hangStreamBody(opts && opts.signal),
  });
  let openaiTimedOut = false;
  try {
    await openaiChatOnce({
      baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
      apiKey: 'anonymous',
      model: 'kilo-auto/free',
      title: 'Title',
      text: 'Body',
      question: '__summarize__',
      stream: true,
      onDelta: () => {},
      timeoutMs: 80,
      fetchImpl: hangOpenaiFetch,
    });
  } catch (e) {
    openaiTimedOut = !!(e && (e.code === 'openai_chat_timeout' || /timeout/i.test(String(e.message))));
  }
  assert.equal(openaiTimedOut, true);

  // Kilo 只刷 `: KILO PROCESSING` 注释、没有正文 data：首包超时 + 排队提示
  const processingOnlyFetch = async () => ({
    ok: true,
    status: 200,
    body: {
      getReader() {
        let n = 0;
        return {
          read() {
            if (n++ < 8) {
              return Promise.resolve({
                done: false,
                value: new TextEncoder().encode(': KILO PROCESSING\n\n'),
              });
            }
            return new Promise(() => {});
          },
          cancel() {},
          releaseLock() {},
        };
      },
    },
  });
  const queueDeltas = [];
  let procTimedOut = false;
  try {
    await openaiChatOnce({
      baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
      apiKey: 'anonymous',
      model: 'kilo-auto/free',
      title: 'Title',
      text: 'Body',
      question: '__summarize__',
      stream: true,
      onDelta: (t) => queueDeltas.push(String(t || '')),
      timeoutMs: 5000,
      firstContentTimeoutMs: 60,
      fetchImpl: processingOnlyFetch,
    });
  } catch (e) {
    procTimedOut = !!(e && (e.code === 'openai_chat_timeout' || /timeout/i.test(String(e.message))));
  }
  assert.equal(procTimedOut, true);
  assert.ok(queueDeltas.some((t) => /排队/.test(t)));

  const hangKimiFetch = async (url, opts) => {
    if (String(url).includes('/api/auth/token/refresh')) {
      return {
        ok: true,
        async json() {
          return { access_token: 'a1', refresh_token: 'r2' };
        },
      };
    }
    if (String(url).endsWith('/api/chat') && opts && opts.method === 'POST') {
      return {
        ok: true,
        async json() {
          return { id: 'chat_hang' };
        },
      };
    }
    if (String(url).includes('/completion/stream')) {
      return { ok: true, body: hangStreamBody(opts && opts.signal) };
    }
    throw new Error('unexpected ' + url);
  };
  let kimiHangTimedOut = false;
  try {
    await chatOnce({
      refreshToken: 'r1',
      text: 'Body',
      question: '__summarize__',
      timeoutMs: 80,
      onDelta: () => {},
      fetchImpl: hangKimiFetch,
    });
  } catch (e) {
    kimiHangTimedOut = !!(e && (e.code === 'chat_stream_timeout' || /timeout/i.test(String(e.message))));
  }
  assert.equal(kimiHangTimedOut, true);

  // 建连前 abort：fetch 直接 AbortError
  const abortFetch = async (url, opts) => {
    if (String(url).includes('/token/refresh')) {
      return {
        ok: true,
        async json() {
          return { access_token: 'a1', refresh_token: 'r2' };
        },
      };
    }
    if (String(url).endsWith('/api/chat')) {
      return {
        ok: true,
        async json() {
          return { id: 'chat_hang' };
        },
      };
    }
    await new Promise((_, rej) => {
      const t = setTimeout(() => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), 30);
      if (opts && opts.signal) {
        opts.signal.addEventListener('abort', () => {
          clearTimeout(t);
          rej(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      }
    });
  };
  let timedOut = false;
  try {
    await chatOnce({
      refreshToken: 'r1',
      text: 'Body',
      question: '__summarize__',
      timeoutMs: 50,
      fetchImpl: abortFetch,
    });
  } catch (e) {
    timedOut = e && (e.code === 'chat_stream_timeout' || /timeout/i.test(String(e.message)));
  }
  assert.equal(timedOut, true);
}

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
// raccoon + zen + workbuddy + chat (loomy lane removed from extension)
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

{
  // reading-mode primary btn must not stay color:#fff on white bg
  const { readFileSync, existsSync } = await import('node:fs');
  const css = readFileSync(join(root, 'daily-image-site-open/site/portal.css'), 'utf8');
  assert.match(css, /\.ino-article\.is-reading \.actions \.btn\.primary\{[^}]*color:var\(--primary\)/);
  const render = readFileSync(join(root, 'daily-image-site-open/site/portal-render.mjs'), 'utf8');
  // "\u6309\u9700\u62bd\u53d6\u5168\u6587"
  const ftLabel = String.fromCharCode(0x6309, 0x9700, 0x62bd, 0x53d6, 0x5168, 0x6587);
  assert.ok(render.includes(ftLabel));
  // 门户选未开通通道须自动 login/connect（不能只 set_provider）
  assert.match(render, /needConnect[\s\S]*kimiBridge\('login'/);
  // 阅读页侧栏：通道卡片替代 <select>，Gemini 进度嵌在卡片内
  assert.match(render, /function paintAiModelCards\b/);
  assert.match(render, /ino-ai-model-card/);
  assert.match(render, /ino-ai-model-card-progress/);
  assert.match(css, /\.ino-ai-model-cards\{/);
  assert.match(render, /id !== 'chrome_ai'/);
  assert.match(render, /Gemini 本机方案已下线/);
  assert.match(render, /paintRaccoonModal/);
  assert.match(render, /openSenseTimeBind/);
  assert.match(render, /ino-ai-bind-modal/);
  assert.match(render, /openai_chat_402/);
  const bridge = readFileSync(join(root, 'extensions/lookon/content-bridge.js'), 'utf8');
  assert.match(bridge, /chromeAiProgress:\s*r\.chromeAiProgress/);
  assert.match(bridge, /raccoon_poll/);
  // 扫码开通字段必须透传，否则门户只能落到「通道处理中」
  assert.match(bridge, /out\.action = result\.action/);
  assert.match(bridge, /out\.authUrl = result\.authUrl/);
  assert.match(bridge, /out\.pendingId = result\.pendingId/);
  assert.match(bridge, /action === 'zen_poll'/);
  const bg = readFileSync(join(root, 'extensions/lookon/background.js'), 'utf8');
  assert.match(bg, /function withTimeout\b/);
  assert.match(bg, /gpt-oss-20b/);
  assert.match(bg, /function startZenBgPoll\b/);
  assert.match(bg, /resumed: true/);
  assert.match(render, /startZenPoll/);
  const fhMan = JSON.parse(
    readFileSync(join(root, 'extensions/lookon-fixed-hosts/manifest.json'), 'utf8')
  );
  assert.equal(fhMan.version, '0.10.30');
  assert.ok(
    !(fhMan.optional_host_permissions || []).includes('https://*/*'),
    'fixed-hosts must not request *://*/*'
  );
  assert.ok(
    (fhMan.optional_host_permissions || []).includes('https://my.onetone.app/*'),
    'fixed-hosts portal origins are optional'
  );
  assert.ok(!(fhMan.host_permissions || []).includes('https://my.onetone.app/*'));
  assert.ok(!(fhMan.content_scripts && fhMan.content_scripts.length));
  assert.match(bg, /status_timeout|withTimeout\(pollWorkbuddy/);
  assert.match(bg, /honorSpecial/);
  assert.match(bg, /streamOnDelta\(payload\)/);
  assert.match(bg, /return await chatKimi\(withMsgs\)/);
  // Kimi：仅 forceSync/开通时同步标签；鉴权失败可回落公共通道
  assert.match(bg, /function warmKimiSession/);
  assert.match(bg, /仅显式 forceSync/);
  assert.match(bg, /_kimiFallback/);
  assert.match(bg, /type === 'warm_kimi'/);
  assert.match(bg, /不自动从已开 Kimi 标签偷读/);
  // Portal chat must visibly start; Kilo↔Pollinations 竞速须用户勾选备用
  assert.match(bg, /onDelta\('\（正在生成…\）'\)/);
  assert.match(bg, /hasPublicFailover\(\)[\s\S]*Promise\.any\(\[kiloP, polP\]\)/);
  assert.match(bg, /setTimeout\(\(\) => \{[\s\S]*runJson\(alt, alt\.defaultModel\)[\s\S]*\}, 6000\)/);
  const kimiCore = readFileSync(join(root, 'extensions/lookon/kimi-core.js'), 'utf8');
  assert.match(kimiCore, /KIMI_STREAM_TIMEOUT_MS = 150_000/);
  assert.match(kimiCore, /accessToken\/chatId 可由 warm/);
  const assist = readFileSync(join(root, 'daily-image-site-open/lib/ai-assist.mjs'), 'utf8');
  assert.match(assist, /action === 'chat'[\s\S]*210000/);
  assert.match(assist, /action === 'login'[\s\S]*20000/);
  assert.match(assist, /opts\.maxChars/);
  assert.match(render, /warm_kimi/);
  // 点标题：抽全文 + 开 AI；抽成功且通道可用则自动解读
  assert.match(render, /function openAiPanelForArticle\b/);
  assert.match(
    render,
    /if \(enableFt && !gallery && !isMusic\) \{[\s\S]*loadFull\(href, h\);/
  );
  assert.match(
    render,
    /openAiPanelForArticle\(href, \{[\s\S]*interpret: !!\(out && out\.ok && canUseAiTransport\(\)\)/
  );
  // 过目站联动默认关：SW 顶层不得无条件 ensurePortalBridges
  assert.match(bg, /lookon_portal_integration/);
  assert.match(bg, /hasPortalIntegration/);
  assert.match(bg, /setPortalIntegration/);
  assert.match(bg, /type === 'portal_integration'/);
  assert.match(bg, /portal_integration_off/);
  assert.match(bg, /migratePortalIntegrationIfNeeded/);
  assert.match(bg, /reconcilePortalIntegrationPermission/);
  assert.match(bg, /hasPortalOriginsGranted/);
  assert.match(bg, /registerPortalContentScript/);
  assert.match(bg, /reloadOpenPortalTabs/);
  assert.match(bg, /await reloadOpenPortalTabs\(\)\.catch/);
  assert.match(bg, /CTX_PAGE_INTERPRET/);
  assert.match(bg, /用 Lookon 解读此页/);
  const packSrc = readFileSync(join(root, 'scripts/package-lookon-store.mjs'), 'utf8');
  assert.match(packSrc, /OPTIONAL_HOST_ALLOW/);
  assert.match(packSrc, /https:\/\/my\.onetone\.app\/\*/);
  assert.match(packSrc, /https:\/\/onetone\.pages\.dev\/\*/);
  assert.doesNotMatch(
    bg,
    /^ensurePortalBridges\(\)\.catch\(\(\) => \{\}\);/m,
    'SW top-level must not call ensurePortalBridges unconditionally'
  );
  assert.doesNotMatch(bg, /ensurePortalBridges\(\)\.catch\(\(\) => \{\}\);\s*\nensureWorkbuddyUaRule/);
  assert.doesNotMatch(bg, /syncPortalClients\(\)\.catch\(\(\) => \{\}\);\s*\nensureWorkbuddyUaRule/);
  assert.match(bg, /勿带 url：同 URL 的 tabs\.update/);
  // 完整版：fetch/Jina 失败后后台开页渲染再抽
  assert.match(bg, /function fetchPageTextViaBackgroundTab\b/);
  assert.match(bg, /function readTabEmbeddedArticle\b/);
  assert.match(bg, /via: 'background_tab'/);
  assert.match(bg, /background_tab_embedded/);
  assert.match(bg, /nudgeTabForSpa/);
  assert.match(bg, /pageLooksLikeCaptcha/);
  assert.match(bg, /needs_captcha/);
  assert.match(bg, /站点弹出了验证码/);
  assert.match(bg, /emitPageTextProgress/);
  assert.match(bg, /page_text_progress/);
  assert.match(bridge, /page_text_progress/);
  assert.match(assist, /onProgress/);
  assert.match(assist, /progressId/);
  // 微信公众号：跳过无效网络串行，Jina∥后台，复用 sn/__biz 标签
  assert.match(bg, /function isWeixinArticleUrl\b/);
  assert.match(bg, /function weixinArticleKey\b/);
  assert.match(bg, /function findOpenArticleTab\b/);
  assert.match(bg, /function prepareWeixinTab\b/);
  assert.match(bg, /function fetchWeixinPageTextSilent\b/);
  assert.match(bg, /function firstOkResult\b/);
  assert.match(bg, /Jina 与后台开页并行/);
  assert.match(bg, /background_tab_reuse/);
  assert.match(bg, /展开全文/);
  assert.match(bg, /lookon_bg_tab_extract/);
  assert.match(bg, /bg_tab_extract_off/);
  assert.match(bg, /hasBgTabExtract\(\)/);
  assert.match(bg, /type === 'bg_tab_extract'/);
  assert.match(bridge, /bg_tab_extract/);
  assert.match(bg, /type === 'reading_boost'/);
  assert.match(bridge, /reading_boost/);
  assert.match(render, /function setReadingBoost\b/);
  assert.match(render, /function paintReadingBoostSwitch\b/);
  assert.match(render, /kimiBridge\('reading_boost'/);
  assert.match(render, /isReadingBoostStatusNoise/);
  assert.match(render, /var aiModelPickerOpen = false/);
  assert.match(render, /aiModelPickerOpen = false/);
  assert.match(assist, /opts\.enable != null/);
  assert.match(bg, /readingBoost/);
  assert.match(bg, /静默抓取正文不足/);
  assert.doesNotMatch(bg, /可在 AI 阅读顶部打开/);
  assert.match(bridge, /readingBoost: !!r\.readingBoost/);
  assert.doesNotMatch(bridge, /ensurePortalReadingBoostSwitch/);
  assert.match(render, /正在重试抽取/);
  assert.match(render, /forgetFullText\(href\)/);
  assert.match(bg, /chrome\.tabs\.create\(\{ url, active: false \}\)/);
  // P0/P1 落地：meta 轮询、Jina 同意、商店无 localhost
  assert.match(bg, /function activePageMeta\b/);
  assert.match(bg, /type === 'active_page_meta'/);
  assert.match(bg, /jina_consent_required/);
  assert.match(bg, /lookon_jina_consent/);
  assert.match(bg, /lookon_public_failover/);
  const manifest = JSON.parse(readFileSync(join(root, 'extensions/lookon/manifest.json'), 'utf8'));
  assert.equal(manifest.version, '0.10.30');
  assert.ok(!(manifest.host_permissions || []).some((p) => /localhost|127\.0\.0\.1/.test(p)));
  assert.ok(!(manifest.host_permissions || []).includes('https://my.onetone.app/*'));
  assert.ok(!(manifest.host_permissions || []).includes('https://onetone.pages.dev/*'));
  assert.ok((manifest.optional_host_permissions || []).includes('https://my.onetone.app/*'));
  assert.ok((manifest.optional_host_permissions || []).includes('https://onetone.pages.dev/*'));
  assert.ok(!(manifest.content_scripts && manifest.content_scripts.length));
  // 本机 Gemini 未下发：商店 manifest 不得再声明 gemini/chrome-ai WAR
  const warRes = (manifest.web_accessible_resources || []).flatMap((w) => w.resources || []);
  assert.ok(!warRes.some((r) => /gemini|chrome-ai/i.test(String(r))));
  const side = readFileSync(join(root, 'extensions/lookon/sidepanel.js'), 'utf8');
  assert.match(side, /pending \/ 后台轮询继续/);
  assert.match(side, /refreshPageCtxMeta/);
  assert.match(side, /function paintPageHead\b/);
  assert.match(side, /同 URL 的 complete：勿 cancel/);
  assert.match(side, /let autoFollowEnabled = false/);
  assert.match(side, /resolveAutoFollowPref/);
  assert.match(side, /AUTO_FOLLOW_CONSENT_V2_KEY/);
  assert.doesNotMatch(side, /lookon_auto_follow_default_on/);
  assert.match(side, /开启「跟随解读」后，扩展会读取当前及你之后切换到的页面/);
  assert.match(side, /setAutoSkipHint/);
  {
    const prefSrc = readFileSync(join(ext, 'auto-follow-pref.js'), 'utf8');
    assert.match(prefSrc, /lookon_auto_follow/);
    assert.match(prefSrc, /lookon_auto_follow_consent_v2/);
    const { resolveAutoFollowPref, AUTO_FOLLOW_KEY, AUTO_FOLLOW_CONSENT_V2_KEY } =
      await import(pathToFileURL(join(ext, 'auto-follow-pref.js')).href + '?t=' + Date.now());
    // 升级：旧版写过 true、无新同意 → 必须关
    const legacy = resolveAutoFollowPref({ [AUTO_FOLLOW_KEY]: true });
    assert.equal(legacy.enabled, false);
    assert.equal(legacy.migrateOff, true);
    // 新装缺省
    const fresh = resolveAutoFollowPref({});
    assert.equal(fresh.enabled, false);
    assert.equal(fresh.migrateOff, false);
    // 已同意后尊重开关
    assert.equal(
      resolveAutoFollowPref({
        [AUTO_FOLLOW_KEY]: true,
        [AUTO_FOLLOW_CONSENT_V2_KEY]: true,
      }).enabled,
      true
    );
    assert.equal(
      resolveAutoFollowPref({
        [AUTO_FOLLOW_KEY]: false,
        [AUTO_FOLLOW_CONSENT_V2_KEY]: true,
      }).enabled,
      false
    );
  }
  assert.doesNotMatch(side, /重载扩展后过目页会自动刷新/);
  const sideHtml = readFileSync(join(root, 'extensions/lookon/sidepanel.html'), 'utf8');
  assert.match(sideHtml, /page-head-title/);
  assert.doesNotMatch(sideHtml, /id="chkAutoFollow" checked/);
  assert.match(sideHtml, /chkReadingBoost/);
  assert.match(sideHtml, /默认关闭。开启后：切页可自动解读/);
  assert.match(sideHtml, /chkBgTabExtract/);
  assert.match(sideHtml, /细分设置（高级）/);
  assert.doesNotMatch(sideHtml, /extVerBar/);
  assert.match(side, /applyReadingBoost/);
  assert.match(side, /paintBoostMaster/);
  assert.match(side, /applyPortalIntegration/);
  assert.match(side, /paintPortalIntegration/);
  assert.match(side, /maybeRunPendingPageInterpret/);
  assert.match(sideHtml, /chkPortalIntegration/);
  assert.match(sideHtml, /过目站联动/);
  assert.doesNotMatch(sideHtml, /btnClearPortal/);
  assert.doesNotMatch(sideHtml, /注册「过目」收藏保存/);
  assert.ok(
    (manifest.optional_host_permissions || []).every((p) => p.startsWith('https://')),
    'optional hosts must be https-only'
  );
  assert.ok(!(manifest.optional_host_permissions || []).includes('*://*/*'));
  assert.match(bg, /SILENT_READ_ALL = \['https:\/\/\*\/\*'\]/);
  const privacy = readFileSync(join(root, 'docs/lookon-privacy.md'), 'utf8');
  assert.match(privacy, /扩展版本\*\*：0\.11\.25/);
  assert.match(privacy, /过目站联动/);
  assert.match(privacy, /划词工具栏/);
  assert.match(privacy, /页面悬浮球/);
  assert.match(privacy, /AI 目录/);
  assert.match(privacy, /IndexedDB/);
  assert.match(privacy, /升级说明/);
  assert.match(privacy, /Limited Use/);
  assert.match(privacy, /chrome\.storage\.sync[\s\S]*guomuPref/);
  const listingPath = join(root, 'extensions/lookon/STORE_LISTING.md');
  if (existsSync(listingPath)) {
    const listing = readFileSync(listingPath, 'utf8');
    assert.match(listing, /版本：`0\.11\.25`/);
    assert.match(listing, /过目站联动/);
    assert.match(listing, /划词工具栏|页面悬浮球|AI 目录/);
  }
  const privacyHtml = readFileSync(join(root, 'website/lookon-privacy.html'), 'utf8');
  assert.match(privacyHtml, /扩展版本<\/strong>：0\.11\.25/);
  assert.match(privacyHtml, /Extension version<\/strong>: 0\.11\.25/);
  assert.match(privacyHtml, /划词工具栏/);
  assert.match(privacyHtml, /页面悬浮球/);
  assert.match(privacyHtml, /AI 目录/);
  assert.match(privacyHtml, /IndexedDB/);
  assert.match(privacyHtml, /Portal integration/);
  assert.match(privacyHtml, /Upgrade note/);
  assert.match(privacyHtml, /过目站联动/);
  assert.match(privacyHtml, /升级说明/);
  assert.doesNotMatch(privacyHtml, /Extension version<\/strong>: 0\.10\.30/);
  assert.doesNotMatch(privacyHtml, /Optional host access is <code>https:\/\/\*\/\*<\/code> only/);
  assert.match(privacyHtml, /Limited Use/);
  assert.match(bg, /lookon_chrome_ai_progress/);
  assert.match(bg, /chromeAiProgress/);
  assert.equal(providerById('chrome_ai'), null);
  const prog = await import(pathToFileURL(join(ext, 'chrome-ai-progress.js')).href + '?t=' + Date.now());
  assert.equal(prog.pctFromProgressMessage('本机模型下载 42%'), 42);
  assert.equal(prog.pctFromProgressMessage('nope'), null);
}

{
  const { sanitizeUrlForJina } = await import(
    pathToFileURL(join(ext, 'jina-url.js')).href + '?t=' + Date.now()
  );
  const cleaned = sanitizeUrlForJina(
    'https://ex.test/a?utm_source=x&id=1&access_token=secret&ok=yes#frag'
  );
  assert.ok(!cleaned.includes('utm_source'), cleaned);
  assert.ok(!cleaned.includes('access_token'), cleaned);
  assert.ok(cleaned.includes('id=1'), cleaned);
  assert.ok(cleaned.includes('ok=yes'), cleaned);
  assert.ok(!cleaned.includes('#'), cleaned);
  assert.equal(sanitizeUrlForJina('not a url'), 'not a url');
}

console.log('ok test-lookon');
