#!/usr/bin/env node
/**
 * 讯飞（Loomy）签名改造护栏 —— 确认 app 级密钥没有回到客户端。
 *   node scripts/test-loomy-sign-service.mjs
 *
 * 背景：app 级 AccessKey 一旦进客户端就等于公开 ——
 * 仓库 raw 匿名可读、已发布的安装包可解包，别人拿去就能冒用你的身份
 * 给任意手机号发验证码。2026-11-22 起改成：客户端本地算 body 的
 * Content-MD5 指纹，服务端签名，密钥只存在于 Cloudflare Secret。
 *
 * 这个套件钉住「密钥不在客户端」这件事，防止以后被顺手改回去。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'daily-image-site-open');

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      if (name === 'target' || name === 'node_modules' || name === '.git') continue;
      walk(full, ext, out);
    } else if (!ext || full.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

// ---- 1. 客户端源码里不能有密钥、不能有 HMAC -------------------------------

const loomyRs = path.join(ROOT, 'src-tauri', 'src', 'loomy_oauth.rs');
const rs = read(loomyRs);

assert.ok(!/ACCESS_KEY_ID/.test(rs), 'loomy_oauth.rs 里不允许再出现 ACCESS_KEY_ID');
assert.ok(!/ACCESS_KEY_SECRET/.test(rs), 'loomy_oauth.rs 里不允许再出现 ACCESS_KEY_SECRET');
assert.ok(!/hmac/i.test(rs), 'loomy_oauth.rs 里不允许再出现 hmac');
assert.ok(!/sha1/i.test(rs), 'loomy_oauth.rs 里不允许再出现 sha1');
assert.ok(!/account \{/.test(rs), '客户端不允许自己拼 Authorization 头');
assert.ok(!/HmacSha1/.test(rs), '客户端不允许再有 HmacSha1');

// 新的调用路径必须在
assert.ok(/const SIGN_BASE: &str = "https:\/\/[^"]+"/.test(rs), '必须保留 https 的 SIGN_BASE');
assert.ok(/fn fetch_signed_headers/.test(rs), '必须保留 fetch_signed_headers');
assert.ok(/content_md5_b64/.test(rs), '客户端必须自己算 Content-MD5 指纹');

// 全仓 Rust 源码：不允许再有 hmac / sha1 的直接使用
for (const file of walk(path.join(ROOT, 'src-tauri', 'src'), '.rs')) {
  const text = read(file);
  assert.ok(!/\bhmac::/.test(text), `${file} 不允许再用 hmac::`);
  assert.ok(!/\bsha1::/.test(text), `${file} 不允许再用 sha1::`);
}

// Cargo.toml：依赖也一起去掉
const cargoToml = read(path.join(ROOT, 'src-tauri', 'Cargo.toml'));
assert.ok(!/^\s*hmac\s*=/m.test(cargoToml), 'Cargo.toml 不允许再有 hmac 依赖');
assert.ok(!/^\s*sha1\s*=/m.test(cargoToml), 'Cargo.toml 不允许再有 sha1 依赖');

// ---- 2. 服务端签名代码里不能有硬编码密钥 ---------------------------------

const signFiles = [
  path.join(SITE, 'lib', 'loomy-signature.mjs'),
  path.join(SITE, 'lib', 'loomy-sign-service.mjs'),
  path.join(SITE, 'functions', 'loomy-sign', 'index.js'),
];
for (const file of signFiles) {
  assert.ok(fs.existsSync(file), `缺少签名服务文件：${file}`);
  const text = read(file);
  // 形如 ACCESS_KEY_ID = "..." 的硬编码
  assert.ok(
    !/ACCESS_KEY[A-Z_]*\s*[:=]\s*['"][^'"]{8,}['"]/.test(text),
    `${file} 里不允许硬编码密钥`,
  );
  // 形如 "2thryby66wxi53sk" 这类真实密钥字面量的兜底（长度与字符集特征）
  assert.ok(
    !/['"][a-z0-9]{16,}['"]/.test(text),
    `${file} 里出现疑似密钥字面量，必须改成从 Secret 读`,
  );
}

// 密钥必须来自环境变量（Cloudflare Secret）
const service = read(path.join(SITE, 'lib', 'loomy-sign-service.mjs'));
assert.ok(/env\?\.LOOMY_ACCESS_KEY_ID/.test(service), '密钥必须从 env.LOOMY_ACCESS_KEY_ID 读');
assert.ok(/env\?\.LOOMY_ACCESS_KEY_SECRET/.test(service), '密钥必须从 env.LOOMY_ACCESS_KEY_SECRET 读');
assert.ok(/sign_not_configured/.test(service), '缺密钥必须显式报错，不能静默');

// 路径白名单必须存在（否则等于开放「任意 body 签名器」）
const sig = read(path.join(SITE, 'lib', 'loomy-signature.mjs'));
assert.ok(/SIGNABLE_PATHS/.test(sig), '必须有路径白名单 SIGNABLE_PATHS');
assert.ok(sig.includes('/login/phone/sendMsgCode'), '白名单必须含 sendMsgCode');
assert.ok(sig.includes('/login/phone/checkCode'), '白名单必须含 checkCode');

// ---- 3. 扩展侧不许再有讯飞通道 --------------------------------------------

for (const file of walk(path.join(ROOT, 'extensions', 'lookon'))) {
  const text = read(file);
  assert.ok(!/xunfei/i.test(text), `${file} 不允许再出现 xunfei`);
  assert.ok(!/loomyad/i.test(text), `${file} 不允许再出现 loomyad`);
  assert.ok(!/GM3LOOMY/.test(text), `${file} 不允许再出现 GM3LOOMY`);
}

console.log('ok test-loomy-sign-service');
