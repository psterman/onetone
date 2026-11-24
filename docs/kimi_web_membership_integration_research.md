# Kimi 会员登录与网页分析接入调研

## 目标

在阅读页面右侧提供 AI 辅助阅读能力：

- 用户点击后跳转 Kimi 登录；
- 用户使用自己的 Kimi 会员账号；
- 登录后可以总结当前网页、回答针对文章的问题；
- 用户不需要填写 API Key；
- 用户不需要安装第三方扩展（这是期望目标，但目前存在技术限制）。

## 当前项目状态

当前项目已经有一个右侧“AI 阅读”窗口，支持：

- 总结当前文章；
- 针对文章追问；
- 清空对话；
- 配置 OpenAI 兼容的 Base URL、API Key 和 Model；
- 通过 `/ai/chat` 服务端代理调用模型。

此前还实现过一个实验性的 Kimi Chrome 扩展桥接方案，但该方案要求用户安装扩展，不符合最终产品目标。

线上阅读页：

- https://my.onetone.app/site/portal

## 已确认的关键事实

### 1. 普通网页不能读取 Kimi 登录态

用户从本站跳转到 `kimi.com` 登录后：

- Kimi 的 Cookie 属于 `kimi.com`；
- Kimi 的 `localStorage` 属于 `kimi.com`；
- `my.onetone.app` 无法读取这些数据；
- `iframe` 不能绕过同源策略和页面嵌入限制；
- 普通网页不能调用 `chrome.scripting`。

因此下面的流程目前无法通过普通网页直接实现：

```text
本站 → Kimi 登录 → 返回本站 → 自动使用 Kimi 网页会员额度
```

除非 Kimi 提供公开的第三方 OAuth 授权协议。

### 2. Kimi Copilot Chrome 插件是如何实现的

从 Chrome 官方分发的 Kimi Copilot 1.14.1 安装包中确认，其核心方式是：

1. 使用 `chrome.scripting.executeScript` 在 Kimi 页面上下文执行代码。
2. 读取 Kimi 页面中的：

   ```js
   localStorage.getItem('refresh_token')
   ```

3. 调用 Kimi 网页内部接口：

   ```text
   https://www.kimi.com/api/auth/token/refresh
   https://www.kimi.com/api/chat
   https://www.kimi.com/api/chat/{chat_id}/completion/stream
   ```

4. 读取当前网页正文。
5. 把正文提交给 Kimi 内部会话接口。
6. 在 Chrome `sidePanel` 中显示回答。

它使用的权限包括：

```json
[
  "sidePanel",
  "activeTab",
  "storage",
  "scripting",
  "notifications"
]
```

并声明了：

```json
[
  "https://*.kimi.com/*",
  "https://*.volces.com/*"
]
```

所以 Chrome 插件不是获得了普通网页没有的 Kimi OAuth，而是利用扩展权限读取浏览器里已经存在的登录态。

参考：

- Chrome Scripting API：https://developer.chrome.com/docs/extensions/reference/api/scripting
- Kimi Copilot：https://chromewebstore.google.com/detail/kimi-copilot-%E7%BD%91%E9%A1%B5%E6%80%BB%E7%BB%93%E5%8A%A9%E6%89%8B/icmdpfpmbfijfllafmfogmdabhijlehn

### 3. 已对 Kimi 内部接口进行只读探测

未携带用户令牌时得到：

```text
GET /api/auth/token/refresh
→ 401 auth.token.invalid
→ 授权已过期，请重新登录

POST /api/chat
→ 401 auth.token.empty
→ 授权不存在，请重新登录

OPTIONS /api/auth/token/refresh
→ 405 Method Not Allowed

OPTIONS /api/chat
→ 405 Method Not Allowed
```

接口存在，并且部分响应包含 `Access-Control-Allow-Origin: *`，但没有有效登录令牌时仍然无法调用。

### 4. Kimi 官方 API 与网页会员是两套产品

Kimi 官方明确区分：

- Kimi 开放平台 API；
- Kimi 网页会员；
- Kimi Code。

它们的余额、Key 和权益不互通。网页会员登录态不能直接转换成开放平台 API Key。

参考：

- https://www.kimi.com/help/kimi-api/api-overview
- https://www.kimi.com/help/kimi-api/api-troubleshooting

## GitHub 方案调研

### 方案 A：xiaoY233/Kimi-Free-API

仓库：

https://github.com/xiaoY233/Kimi-Free-API

特点：

- 将 Kimi 网页内部接口包装成 OpenAI 兼容接口；
- 使用 `refresh_token` 作为 Bearer Token；
- 支持多轮对话、搜索、文件、图片和流式输出；
- 可以作为本站的后端代理。

问题：

- 依赖 Kimi 非公开接口；
- 需要用户提供或让服务端获取 `refresh_token`；
- 集中保存令牌会带来账号接管风险；
- 接口可能随时变化；
- 项目作者自己也提示逆向 API 不稳定，不建议商用。

结论：适合个人快速验证，不适合直接作为公网 SaaS 的正式架构。

### 方案 B：andrewChang/kimi_official_api

仓库：

https://github.com/andrewChang/kimi_official_api

特点：

- 同样将 Kimi 网页接口包装成 OpenAI 兼容服务；
- 支持流式、多轮、搜索和长文分析。

问题：

- 仍然依赖 `refresh_token`；
- 仍然是逆向接口；
- 项目 README 明确提示不稳定、仅建议自用；
- 不建议把多个用户令牌放在公共服务器。

结论：与方案 A 类似，适合研究和原型验证。

### 方案 C：lesterppo/hermes-web-clis

仓库：

https://github.com/lesterppo/hermes-web-clis

特点：

- 使用独立 Chrome Profile；
- 用户在本机登录 Kimi；
- 本地程序读取访问令牌和刷新令牌；
- 之后可以在本机直接调用 Kimi，不必每次启动浏览器。

结论：这是“使用 Kimi 网页会员且不把令牌上传到本站”相对安全的实现方向，但需要用户运行本地 CLI 或伴侣程序。

### 方案 D：MoonshotAI/kimi-code

仓库：

https://github.com/MoonshotAI/kimi-code

特点：

- Kimi 官方项目；
- 支持 Kimi Code OAuth；
- 可以启动本地 `kimi web` 服务；
- 本地服务提供 REST API 和 WebSocket API。

限制：

- 这是 Kimi Code 的 OAuth，不是普通 Kimi 网页会员的第三方 OAuth；
- 本地 API 需要 Bearer Token；
- 需要用户本机安装和运行 Kimi Code；
- 不能直接作为本站公网登录回调。

结论：如果目标用户拥有 Kimi Code 会员，这是最正规的方法；如果目标是普通 Kimi 网页会员，则不完全匹配。

### 方案 E：onllm-dev/onWatch

文档：

https://github.com/onllm-dev/onWatch/blob/main/docs/KIMI_SETUP.md

特点：

- 研究并使用 Kimi Code OAuth Token；
- 涉及 `auth.kimi.com/api/oauth/token`；
- 可以刷新 Kimi Code 的 OAuth Token。

限制：

- 面向 Kimi Code OAuth；
- 不是普通网页 Kimi 会员聊天接口；
- 不应直接复制成普通 Kimi 账号的登录方案。

## 方案对比

| 方案 | 使用普通 Kimi 网页会员 | 是否需要 API Key | 是否需要用户安装东西 | 安全性 | 稳定性 |
|---|---:|---:|---:|---:|---:|
| 官方 Moonshot API | 否，使用 API 余额 | 是 | 否 | 高 | 高 |
| Kimi-Free-API | 是 | 否 | 否，但需令牌代理 | 低 | 低到中 |
| kimi_official_api | 是 | 否 | 否，但需令牌代理 | 低 | 低 |
| hermes-web-clis 本地桥 | 是 | 否 | 是 | 中到高 | 中 |
| 自建 Chrome 扩展 | 是 | 否 | 是 | 中 | 中 |
| Kimi Code OAuth | 仅 Kimi Code | 否 | 需要 Kimi Code | 高 | 高 |

## 最适合当前目标的结论

如果目标是：

> 用户用自己的普通 Kimi 会员登录，本站分析网页，不填 API Key。

最适合的架构是：

```text
本站阅读页
    ↓ localhost 请求
本地 Kimi Bridge
    ↓
独立 Chrome Profile / 用户已登录的 Kimi
    ↓
Kimi 内部接口
    ↓
返回文章分析结果
```

推荐使用 `hermes-web-clis` 的思路改造成 Windows 本地伴侣程序：

- 用户第一次启动伴侣程序；
- 伴侣程序打开 Kimi 登录页；
- 用户自行完成登录；
- 令牌保存在本机安全存储中；
- 阅读网页通过 `http://127.0.0.1:<port>` 请求本地程序；
- 本地程序调用 Kimi 并返回总结结果；
- 令牌不发送到 `my.onetone.app`。

## 不建议的方案

不建议在公网服务端收集所有用户的 `refresh_token`，然后统一调用 Kimi 内部接口。原因包括：

- 令牌泄露后可能导致账号被接管；
- Kimi 内部接口可能随时变更；
- 可能触发账号风控；
- 可能违反服务条款；
- 难以向用户解释令牌的存储和使用范围。

## 下一步开发建议

如果继续实现，应拆成两个组件：

### 本地 Kimi Bridge

- Windows 可执行程序或 Tauri sidecar；
- 提供 `/status`、`/login`、`/chat`、`/logout`；
- 使用独立 Chrome Profile；
- 首次登录由用户完成；
- 本地保存 Token；
- 默认只监听 `127.0.0.1`；
- 每次请求限制正文长度和并发数；
- 不向云端日志输出 Token。

### 阅读网页

- 先检测本地 Bridge 是否运行；
- 运行时显示“Kimi 本地登录已连接”；
- 未运行时提供启动说明；
- 把当前文章标题、正文和问题发送到 `/chat`；
- 显示总结和连续问答；
- 保留官方 API Key 作为备用通道。

## 需要其他 AI 重点分析的问题

1. Windows 下使用独立 Chrome Profile 获取 Kimi 登录态是否可行？
2. 是否可以使用 Playwright、CDP 或 WebView2 完成登录而不暴露 Token？
3. 如何将 `Kimi-Free-API` 的协议适配成只监听 localhost 的本地 Bridge？
4. 如何避免本地 Bridge 被其他网页滥用？
5. 是否应采用 Kimi Code 官方 OAuth，而放弃普通网页会员？
6. Kimi 内部接口的请求头、SSE 协议和 Token 刷新是否需要定期适配？
7. Windows Tauri sidecar、Node CLI、Python 服务哪个更适合本项目？
8. 如何设计用户首次登录、退出登录、令牌失效和重新授权流程？
9. 如何在不上传用户正文和 Token 的情况下完成错误诊断？
10. 产品是否需要把“普通 Kimi 会员模式”和“官方 API 模式”明确分开？

## 最终判断

纯普通网页无法仅通过跳转 Kimi 登录来调用普通 Kimi 会员能力，因为 Kimi 没有公开网页聊天 OAuth 回调协议。

技术上最接近目标的是 `Kimi-Free-API`，但它依赖逆向接口和 `refresh_token`，不适合直接商用。

从安全性和可维护性看，最佳落地路线是本地 Kimi Bridge：登录和 Token 留在用户本机，本站只请求 localhost。

如果要求完全不安装任何本地组件，则只能使用 Kimi 官方 API Key，不能使用普通 Kimi 网页会员登录态。

## 最快落地（已实现原型）

Chrome 用户侧载伴侣扩展即可，目录：

`extensions/lookon`

- 用户登录 kimi.com → 扩展读取 `refresh_token`（仅本机）
- **点工具栏图标打开 Chrome `sidePanel`（AI 阅读）**：总结当前页 / 追问
- 阅读页也可通过 `postMessage` / `page-client.js` 调 `status` / `chat`
- 不经 OneTone 云端存 Token
- 安装与协议见该目录 `README.md`（当前版本 `0.7.0`）
- v0.3：侧边栏可选 **Kimi 网页** / **Kilo freemodel**
- v0.4：侧栏接入 **Raccoon 微信扫码**
- v0.5：侧栏接入 **Loomy（讯飞星火）短信登录**（复用桌面 `loomy_oauth`）
- v0.6：侧栏接入 **OpenCode Zen 设备 OAuth**（复用桌面 `opencode_zen_oauth`）
- v0.7：小白向页面助手——**Pollinations / Chrome 本机 AI / WorkBuddy 网页登录**；侧栏分组（免登录 vs 扫码登录）、当前页上下文、快捷芯片（总结/要点/通俗/翻译）、可切换模型；不接自定义 API Key
