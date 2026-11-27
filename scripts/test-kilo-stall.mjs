/**
 * Stall / truncation remedies for Kilo streams.
 * Run: node scripts/test-kilo-stall.mjs
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ext = join(dirname(fileURLToPath(import.meta.url)), '..', 'extensions', 'lookon');
const { looksTruncatedAnswer, readOpenaiSseStream, openaiChatOnce } = await import(
  pathToFileURL(join(ext, 'openai-core.js')).href
);

const cut =
  '4. 单独标出不确定处\n- 版主空缺原因：页面只显示「版主：空缺」，未说明为何空缺。\n- 官方定位：虽叫「发现」，具体官方定位并不清楚。\n- 版块规则细节：页面未列出完整发帖规则，需在版内查看或联系管理员';
assert.ok(cut.length >= 80);
assert.equal(looksTruncatedAnswer(cut), true);
assert.equal(looksTruncatedAnswer(cut + '。'), false);
assert.equal(looksTruncatedAnswer('短'), false);

let n = 0;
let pendingResolve = null;
const idleBody = {
  getReader() {
    return {
      read() {
        if (n === 0) {
          n = 1;
          return Promise.resolve({
            done: false,
            value: new TextEncoder().encode(
              `data: {"choices":[{"delta":{"content":${JSON.stringify(cut)}}}]}\n\n`
            ),
          });
        }
        return new Promise((resolve) => {
          pendingResolve = resolve;
        });
      },
      cancel() {
        n = 2;
        if (pendingResolve) {
          pendingResolve({ done: true, value: undefined });
          pendingResolve = null;
        }
      },
      releaseLock() {},
    };
  },
};
const idleOut = await readOpenaiSseStream(idleBody, () => {}, { idleTimeoutMs: 40 });
assert.equal(idleOut, cut);
assert.equal(n, 2);

const piece = '一'.repeat(100);
const hangAfterContent = async () => ({
  ok: true,
  status: 200,
  body: {
    getReader() {
      let sent = false;
      return {
        read() {
          if (!sent) {
            sent = true;
            return Promise.resolve({
              done: false,
              value: new TextEncoder().encode(
                `data: {"choices":[{"delta":{"content":${JSON.stringify(piece)}}}]}\n\n`
              ),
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
const got = await openaiChatOnce({
  baseUrl: 'https://example.test/v1',
  apiKey: 'anonymous',
  model: 'x',
  title: 'T',
  text: 'Body',
  question: '__summarize__',
  stream: true,
  onDelta: () => {},
  timeoutMs: 80,
  idleTimeoutMs: 0,
  fetchImpl: hangAfterContent,
});
assert.ok(got.truncated);
assert.equal(got.answer, piece);

console.log('ok kilo stall remedies');
