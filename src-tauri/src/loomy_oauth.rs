//! Loomy (讯飞) SMS login → model_provider upsert.
//! Protocol aligned with dsh-our-free-model channel-pack loomy-*.
//!
//! 安全说明（2026-11-22）：app 级 AccessKey 不再进客户端。
//! 密钥一旦进二进制就等于公开 —— 仓库 raw 匿名可读、安装包可解包，
//! 别人拿去就能冒用你的身份给任意手机号发验证码。现在改成：
//!   1. 客户端本地组装 body 并算 Content-MD5；
//!   2. 把 { path, contentMd5 } 发给签名服务，换一组签好的请求头；
//!   3. 密钥只存在于 Cloudflare Secret，仓库和安装包里都没有。
//! 签名串第 4 段是 base64(MD5(body)) 而不是 body，所以服务端
//! **看不到手机号与验证码**；上游请求仍由用户自己的 IP 发出，
//! 用户体验（手机号 + 短信验证码）与改动前完全一致。

use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use md5::{Digest as _, Md5};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::data_root::effective_data_root;
use crate::model_provider::{self, ModelProviderConfig};

const PROVIDER_ID: &str = "loomy";
const PROVIDER_NAME: &str = "Loomy（讯飞）";
const ACCOUNT_BASE: &str = "https://account.xfinfr.com";
const CHAT_BASE: &str = "https://loomyad.xunfei.cn/api/v1";
const DEFAULT_MODEL: &str = "spark-x";
const APP_ID: &str = "GM3LOOMY";
const SMS_TTL_SECS: i64 = 300;
const SESSION_TTL_SECS: i64 = 1_209_600;
const HTTP_TIMEOUT_SECS: u64 = 20;
const OK_CODE: &str = "000000";
/// 签名服务地址（app 级密钥由它保管）。可用环境变量覆盖，便于本地联调。
const SIGN_BASE: &str = "https://my.onetone.app/loomy-sign";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LoomyCreds {
    access_token: String,
    #[serde(default)]
    userid: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    access_expires_at: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn trunc_err(s: &str) -> String {
    let t = s.trim();
    if t.len() <= 240 {
        t.to_string()
    } else {
        format!("{}…", &t[..240])
    }
}

fn oauth_path() -> PathBuf {
    effective_data_root()
        .join("freemodel-oauth")
        .join(format!("{PROVIDER_ID}.oauth.json"))
}

fn write_oauth(creds: &LoomyCreds) -> Result<(), String> {
    let path = oauth_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let raw = serde_json::to_string_pretty(creds).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| e.to_string())
}

// 注：原 escape_rfc3986 / build_escaped_path / build_signing_string / auth_headers /
// httpdate_now 随 app 级密钥一起搬到了服务端签名服务
// （daily-image-site-open/functions/loomy-sign），客户端不再需要它们。

fn content_md5_b64(body: &str) -> String {
    if body.is_empty() {
        return String::new();
    }
    let dig = Md5::digest(body.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(dig)
}

fn http_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
        .build()
        .map_err(|e| e.to_string())
}

/// 签名服务地址（可用环境变量覆盖，便于本地联调）。
fn sign_base() -> String {
    std::env::var("ONETONE_LOOMY_SIGN_BASE")
        .ok()
        .map(|v| v.trim().trim_end_matches('/').to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| SIGN_BASE.to_string())
}
/// 向签名服务换取一组签好的请求头。
///
/// 只发 path 与 body 的 Content-MD5 指纹 —— 服务端拿不到 body，
/// 因此看不到手机号与验证码；app 级密钥只在服务端，客户端不持有。
fn fetch_signed_headers(path: &str, content_md5: &str) -> Result<Vec<(String, String)>, String> {
    let client = http_client()?;
    let payload = json!({ "path": path, "contentMd5": content_md5 });
    let resp = client
        .post(sign_base())
        .header("Content-Type", "application/json")
        .header("X-Loomy-Sign", "1")
        .body(serde_json::to_string(&payload).map_err(|e| e.to_string())?)
        .send()
        .map_err(|e| format!("sign_unreachable: {e}"))?;
    let status = resp.status();
    let text = resp.text().map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("sign_http_{status}: {}", trunc_err(&text)));
    }
    let parsed: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if parsed.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let msg = parsed
            .get("error")
            .and_then(|e| e.as_str())
            .unwrap_or("sign_failed");
        return Err(format!("sign_failed: {msg}"));
    }
    let map = parsed
        .get("headers")
        .and_then(|h| h.as_object())
        .ok_or("sign_headers_missing")?;
    let mut out = Vec::new();
    for (k, v) in map {
        out.push((k.clone(), v.as_str().unwrap_or_default().to_string()));
    }
    Ok(out)
}

fn build_account_body(param: Value) -> Value {
    json!({
        "base": {
            "appid": APP_ID,
            "modelid": "Web",
            "version": "1.0.0",
            "devid": "web",
            "ua": "Loomy|Desktop|Electron|macOS",
            "traceid": format!("{:x}{:x}", now_ms(), std::process::id())
        },
        "param": param
    })
}

fn post_account(path: &str, param: Value) -> Result<Value, String> {
    let body_val = build_account_body(param);
    let body = serde_json::to_string(&body_val).map_err(|e| e.to_string())?;
    // Content-MD5 客户端本地算 —— 签名服务只需要这个指纹就能签，
    // 服务端因此看不到 body 里的手机号和验证码。
    let content_md5 = content_md5_b64(&body);
    let headers = fetch_signed_headers(path, &content_md5)?;
    let client = http_client()?;
    let mut req = client.post(format!("{ACCOUNT_BASE}{path}")).body(body.clone());
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("HTTP {status}: {}", trunc_err(&text)));
    }
    let parsed: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let code = parsed
        .get("code")
        .and_then(|c| c.as_str())
        .unwrap_or("");
    if code != OK_CODE {
        let msg = parsed
            .get("desc")
            .and_then(|d| d.as_str())
            .or_else(|| parsed.get("message").and_then(|m| m.as_str()))
            .unwrap_or("loomy_account_error");
        return Err(trunc_err(msg));
    }
    Ok(parsed.get("data").cloned().unwrap_or(Value::Null))
}

fn upsert_provider_with_token(access: &str) -> Result<Value, String> {
    let cfg = ModelProviderConfig {
        id: PROVIDER_ID.into(),
        name: PROVIDER_NAME.into(),
        protocol: "openai_compatible".into(),
        base_url: CHAT_BASE.into(),
        model: DEFAULT_MODEL.into(),
        enabled: true,
        timeout_ms: Some(60_000),
        max_context_tokens: None,
        supports_json: Some(true),
        supports_streaming: Some(false),
        supports_tools: Some(false),
    };
    model_provider::upsert(cfg)?;
    model_provider::set_key(PROVIDER_ID, access)?;
    Ok(json!({ "providers": model_provider::snapshot()? }))
}

fn normalize_phone(phone: &str) -> Result<String, String> {
    let digits: String = phone.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() != 11 || !digits.starts_with('1') {
        return Err("invalid_phone".into());
    }
    Ok(digits)
}

/// Send SMS verification code. Returns `{ ok, msgid }`.
pub fn sms_send(phone: &str) -> Result<Value, String> {
    let phone = normalize_phone(phone)?;
    let data = post_account(
        "/login/phone/sendMsgCode",
        json!({
            "ccode": "86",
            "phone": phone,
            "expire": SMS_TTL_SECS
        }),
    )?;
    let msgid = data
        .get("msgid")
        .and_then(|m| m.as_str())
        .unwrap_or("")
        .to_string();
    if msgid.is_empty() {
        return Err("missing_msgid".into());
    }
    Ok(json!({
        "ok": true,
        "msgid": msgid,
        "channelId": PROVIDER_ID,
        "phone": phone
    }))
}

/// Complete SMS login → upsert loomy provider.
pub fn sms_login(phone: &str, code: &str, msgid: &str) -> Result<Value, String> {
    let phone = normalize_phone(phone)?;
    let code = code.trim();
    let msgid = msgid.trim();
    if code.is_empty() || msgid.is_empty() {
        return Err("missing_code_or_msgid".into());
    }
    let data = post_account(
        "/login/phone/checkCode",
        json!({
            "ccode": "86",
            "phone": phone,
            "mcode": code,
            "msgid": msgid,
            "expire": SESSION_TTL_SECS
        }),
    )?;
    let session = data
        .get("session")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let userid = data
        .get("userid")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    if session.is_empty() {
        return Err("missing_session".into());
    }
    let creds = LoomyCreds {
        access_token: session.clone(),
        userid: userid.clone(),
        phone: phone.clone(),
        access_expires_at: now_ms().saturating_add((SESSION_TTL_SECS as u64).saturating_mul(1000)),
    };
    write_oauth(&creds)?;
    let snapshot = upsert_provider_with_token(&session)?;
    Ok(json!({
        "ok": true,
        "status": "ok",
        "channelId": PROVIDER_ID,
        "userid": userid,
        "phone": phone,
        "snapshot": snapshot
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// body 的 Content-MD5 必须与服务端签名服务算出的指纹一致。
    /// 这个向量同时被 tools/test-loomy-sign.mjs 的黄金向量钉住 ——
    /// 两边任何一边改了 body 形状或 md5 编码，这个套件就会红。
    #[test]
    fn content_md5_matches_golden_vector() {
        let body = concat!(
            r#"{"base":{"appid":"GM3LOOMY","devid":"web","modelid":"Web","traceid":"18f3a2b1c4d5e6f7","#,
            r#""ua":"Loomy|Desktop|Electron|macOS","version":"1.0.0"},"#,
            r#""param":{"ccode":"86","expire":300,"phone":"13800138000"}}"#
        );
        assert_eq!(content_md5_b64(body), "54Gs1n0+8CWYC3LlbS4Aow==");
    }

    /// 上游请求体的 app 身份字段不能被随手改掉。
    #[test]
    fn account_body_shape_is_stable() {
        let val = build_account_body(json!({ "ccode": "86", "phone": "13800138000", "expire": 300 }));
        assert_eq!(val["base"]["appid"], APP_ID);
        assert_eq!(val["base"]["modelid"], "Web");
        assert_eq!(val["base"]["version"], "1.0.0");
        assert_eq!(val["base"]["devid"], "web");
        assert_eq!(val["base"]["ua"], "Loomy|Desktop|Electron|macOS");
        assert_eq!(val["param"]["ccode"], "86");
        assert_eq!(val["param"]["phone"], "13800138000");
    }

    #[test]
    fn phone_normalize_rejects_short() {
        assert!(normalize_phone("123").is_err());
        assert_eq!(normalize_phone("13800138000").unwrap(), "13800138000");
    }
}
