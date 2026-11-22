#!/usr/bin/env node
/**
 * upload-youtube.mjs 的自检 —— 用一个假的 YouTube 服务端跑通全流程。
 *   node scripts/test-upload-youtube.mjs
 *
 * 覆盖：token 刷新 → 创建上传会话 → 分块 PUT（308 续传）→ 完成 → 缩略图 → 播放列表。
 * 真的 YouTube API 一次都不碰。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'upload-youtube.mjs');

// ── 假服务端 ───────────────────────────────────────────────────────

const seen = {
  tokenRefresh: 0,
  init: null,
  chunks: [],
  rangeHeaders: [],
  thumbnail: null,
  playlistItem: null,
  listCalls: 0,
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);

  // 1) 换 token
  if (url.pathname === '/token') {
    seen.tokenRefresh++;
    const form = new URLSearchParams(body.toString());
    assert.equal(form.get('grant_type'), 'refresh_token', '应该用 refresh_token 换');
    assert.ok(form.get('refresh_token'), '必须带 refresh_token');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: 'fake-access-token', expires_in: 3600 }));
    return;
  }

  // 2) 创建上传会话
  if (url.pathname === '/upload/videos' && req.method === 'POST') {
    seen.init = {
      query: Object.fromEntries(url.searchParams),
      body: JSON.parse(body.toString()),
      contentType: req.headers['x-upload-content-type'],
      length: req.headers['x-upload-content-length'],
      auth: req.headers.authorization,
    };
    res.writeHead(200, { Location: `http://127.0.0.1:${server.address().port}/upload/session` });
    res.end();
    return;
  }

  // 3) 分块上传
  if (url.pathname === '/upload/session' && req.method === 'PUT') {
    const range = req.headers['content-range'] || '';
    seen.rangeHeaders.push(range);
    if (range.includes('*/')) {
      // 状态查询
      res.writeHead(308, { Range: 'bytes=0-1023' });
      res.end();
      return;
    }
    seen.chunks.push(body.length);
    const total = Number(range.split('/')[1]);
    const end = Number(range.split(' ')[1].split('-')[1].split('/')[0]) + 1;
    if (end < total) {
      res.writeHead(308, { Range: `bytes=0-${end - 1}` });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'vid_test123', snippet: { title: 'mock' } }));
    return;
  }

  // 4) 缩略图
  if (url.pathname === '/upload/thumbnails/set') {
    seen.thumbnail = { videoId: url.searchParams.get('videoId'), bodyLen: body.length, body };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // 5) 播放列表
  if (url.pathname === '/playlistItems') {
    seen.playlistItem = JSON.parse(body.toString());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // 6) 列视频
  if (url.pathname === '/videos') {
    seen.listCalls++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ items: [{ id: 'vid_test123', snippet: { title: 'mock', privacyStatus: 'private', publishedAt: '2026-11-22T00:00:00Z' } }] }));
    return;
  }

  res.writeHead(404);
  res.end('{}');
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

// ── 造一个假视频 + 假凭据 ─────────────────────────────────────────

const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'yt-test-'));
const videoFile = path.join(tmp, 'demo.mp4');
await fsp.writeFile(videoFile, Buffer.alloc(20 * 1024 * 1024, 7)); // 20MB → 会切成 3 块
const thumbFile = path.join(tmp, 'thumb.jpg');
await fsp.writeFile(thumbFile, Buffer.alloc(1024, 9));

const secretsDir = path.join(ROOT, '.secrets');
await fsp.mkdir(secretsDir, { recursive: true });
const clientFile = path.join(secretsDir, 'youtube-client.json');
const tokenFile = path.join(secretsDir, 'youtube-token.json');
const backup = {};
for (const f of [clientFile, tokenFile]) {
  backup[f] = fs.existsSync(f) ? await fsp.readFile(f, 'utf8') : null;
}
await fsp.writeFile(clientFile, JSON.stringify({ client_id: 'fake-id', client_secret: 'fake-secret' }));
await fsp.writeFile(
  tokenFile,
  JSON.stringify({ access_token: 'expired-token', refresh_token: 'fake-refresh', expiry: Date.now() - 1000 }),
);

function runScript(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: ROOT,
      env: {
        ...process.env,
        YT_TOKEN_ENDPOINT: `${BASE}/token`,
        YT_UPLOAD_INIT: `${BASE}/upload/videos`,
        YT_THUMBNAIL_INIT: `${BASE}/upload/thumbnails/set`,
        YT_API_BASE: `${BASE}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d.toString()));
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

// ── 跑上传 ────────────────────────────────────────────────────────

const r = await runScript([
  'upload',
  videoFile,
  '--title',
  '测试标题',
  '--description',
  '测试简介',
  '--tags',
  'a,b , c',
  '--privacy',
  'unlisted',
  '--category',
  '28',
  '--thumbnail',
  thumbFile,
  '--playlist',
  'PL_test',
]);
assert.equal(r.code, 0, `上传命令应成功：\n${r.out}\n${r.err}`);
assert.match(r.out, /上传完成/);
assert.match(r.out, /https:\/\/www\.youtube\.com\/watch\?v=vid_test123/);
assert.match(r.out, /缩略图已设置/);
assert.match(r.out, /已加入播放列表 PL_test/);

// token 过期 → 应该刷了一次
assert.equal(seen.tokenRefresh, 1, '过期 token 应该刷新一次');

// init 请求的内容
assert.ok(seen.init, '应调用过创建上传会话');
assert.equal(seen.init.query.uploadType, 'resumable');
assert.equal(seen.init.query.part, 'snippet,status');
assert.equal(seen.init.auth, 'Bearer fake-access-token', '应带上刷新的 access token');
assert.equal(seen.init.contentType, 'video/mp4');
assert.equal(seen.init.length, String(20 * 1024 * 1024));
assert.equal(seen.init.body.snippet.title, '测试标题');
assert.equal(seen.init.body.snippet.description, '测试简介');
assert.deepEqual(seen.init.body.snippet.tags, ['a', 'b', 'c'], '标签要去空格');
assert.equal(seen.init.body.snippet.categoryId, '28');
assert.equal(seen.init.body.status.privacyStatus, 'unlisted');

// 分块：20MB / 8MB = 3 块
assert.equal(seen.chunks.length, 3, `应分 3 块，实际 ${seen.chunks.length}`);
assert.equal(seen.chunks[0], 8 * 1024 * 1024);
assert.equal(seen.chunks[1], 8 * 1024 * 1024);
assert.equal(seen.chunks[2], 20 * 1024 * 1024 - 16 * 1024 * 1024);
assert.equal(seen.rangeHeaders[0], 'bytes 0-8388607/20971520');
assert.equal(seen.rangeHeaders[2], 'bytes 16777216-20971519/20971520');

// 缩略图
assert.ok(seen.thumbnail, '应调用过缩略图接口');
assert.equal(seen.thumbnail.videoId, 'vid_test123');
assert.ok(seen.thumbnail.body.toString('utf8').includes('<yt:videoId>vid_test123</yt:videoId>'));
assert.ok(seen.thumbnail.body.toString('utf8').includes('Content-Type: image/jpeg'));

// 播放列表
assert.ok(seen.playlistItem, '应调用过播放列表接口');
assert.equal(seen.playlistItem.snippet.playlistId, 'PL_test');
assert.equal(seen.playlistItem.snippet.resourceId.videoId, 'vid_test123');

// list
const lr = await runScript(['list']);
assert.equal(lr.code, 0, `list 应成功：\n${lr.out}\n${lr.err}`);
assert.match(lr.out, /vid_test123/);
assert.equal(seen.listCalls, 1);

// dry-run 不该发任何请求
const before = seen.tokenRefresh + seen.chunks.length + seen.listCalls;
const dr = await runScript(['upload', videoFile, '--title', 'x', '--dry-run']);
assert.equal(dr.code, 0, `dry-run 应成功：\n${dr.out}\n${dr.err}`);
assert.match(dr.out, /--dry-run/);
assert.equal(seen.tokenRefresh + seen.chunks.length + seen.listCalls, before, 'dry-run 不应调用任何 API');

// ── 清理 ──────────────────────────────────────────────────────────

server.close();
for (const f of [clientFile, tokenFile]) {
  if (backup[f] === null) {
    if (fs.existsSync(f)) await fsp.rm(f);
  } else {
    await fsp.writeFile(f, backup[f]);
  }
}
await fsp.rm(tmp, { recursive: true, force: true });

console.log('ok test-upload-youtube');
