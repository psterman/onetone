# 发视频到 YouTube

把本地视频发到 YouTube 频道。用的是 YouTube Data API v3（`videos.insert`），
脚本零依赖，只用 Node 内置模块：`scripts/upload-youtube.mjs`。

---

## 一、一次性配置（约 10 分钟，只需做一次）

### 1. 建 Google Cloud 项目并启用 API

1. 打开 https://console.cloud.google.com → 新建项目（名字随意，比如 `onetone-media`）
2. 「API 和服务」→「库」→ 搜索 **YouTube Data API v3** → 启用

### 2. 建 OAuth 客户端

「API 和服务」→「凭据」→「创建凭据」→「OAuth 客户端 ID」

- 应用类型：**桌面应用**（Desktop app）
  —— 桌面应用才允许 loopback 回调（`http://127.0.0.1:<端口>`），端口可以随机。
  如果选「Web 应用」，回调地址必须逐字登记，脚本改端口就会失败。
- 创建后拿到 `client_id` 与 `client_secret`

### 3. 写凭据（两种方式任选）

**方式 A：环境变量**（适合临时用）

```powershell
$env:YT_CLIENT_ID = "xxx.apps.googleusercontent.com"
$env:YT_CLIENT_SECRET = "xxxxx"
```

**方式 B：本地文件**（推荐，一次配好长期用）

新建 `.secrets/youtube-client.json`：

```json
{
  "client_id": "xxx.apps.googleusercontent.com",
  "client_secret": "xxxxx"
}
```

> `.secrets/` 已在 `.gitignore` 里，不会进仓库。

### 4. 授权一次

```bash
node scripts/upload-youtube.mjs auth
```

会打印一个授权链接并自动开浏览器 → 登录并同意 → 回调页显示成功 →
token 存到 `.secrets/youtube-token.json`（含 `refresh_token`，之后不用再授权）。

> 脚本只授权**你自己登录的那个频道**。要发到品牌频道，就在该频道所属的
> Google 账号下跑一次 `auth`。

---

## 二、发视频

### 最简

```bash
node scripts/upload-youtube.mjs upload remotion-videos/out/vibecoding-25s.mp4 \
  --title "标题" --description "简介"
```

### 从 Remotion 渲染 → 上传（连着走）

```bash
cd remotion-videos
npm run render:vibecoding          # 产出 out/vibecoding-25s.mp4
cd ..

node scripts/upload-youtube.mjs upload remotion-videos/out/vibecoding-25s.mp4 \
  --title "深夜写代码的人在想什么" \
  --description-file docs/vibecoding-video-desc.md \
  --tags "AI,编程,深夜" \
  --category 28 \
  --privacy private \
  --thumbnail remotion-videos/out/thumbnail.png
```

### 全部选项

| 选项 | 说明 |
|---|---|
| `--title <标题>` | 默认取文件名 |
| `--description <简介>` | 简介 |
| `--description-file <路径>` | 从文件读简介（多行更方便） |
| `--tags a,b,c` | 标签，逗号分隔 |
| `--privacy <可见性>` | `public` / `unlisted` / `private`（**默认 private**） |
| `--category <分类ID>` | 默认 22（人物与博客）。常用：28 科学与技术 · 30 游戏 · 26 风格与美容 · 10 音乐 |
| `--thumbnail <路径>` | 自定义缩略图（≤2MB，建议 1280×720） |
| `--playlist <播放列表ID>` | 发布后加进播放列表 |
| `--made-for-kids` | 标记为儿童内容 |
| `--dry-run` | 只打印要提交的内容，**不调用 API**（改文案时用这个） |

### 看一眼频道上有什么

```bash
node scripts/upload-youtube.mjs list
```

---

## 三、几个必须知道的坑

### 配额：每天最多 6 个视频

YouTube Data API 每天 10000 单位，**每上传一个视频扣 1600** → 一天最多 6 个。
**删掉视频不退配额。** 想反复试文案，就用 `--dry-run`，别真传。

### 发出去撤不回来

上传是**对外不可逆**动作。脚本默认 `--privacy private`，是为了留出检查时间：
先发私有 → 自己看一遍 → 确认没问题再去 YouTube 后台改成公开。
真要一步到位就显式写 `--privacy public`。

### 缩略图

- 尺寸 **1280×720**，JPG 或 PNG，**≤ 2MB**（超了脚本会跳过并提示）
- Remotion 可以出图：`npm run still:thumbnail`（产出 `out/thumbnail.png`）

### 视频格式

推荐 **MP4（H.264 视频 + AAC 音频）**，兼容性最好。
WebM 也能传，但受限于 1080p、不支持 4K HDR。

### 上传中断了

重跑 `upload` 即可 —— 但注意**会新建一个视频**，不会接着上次那个。
脚本本身做了续传（8MB 一块，断了会先查服务端收到哪再续），
但进程被杀 / 网络断了就要重跑。

### 常见报错

| 现象 | 原因 | 怎么办 |
|---|---|---|
| `找不到 YouTube OAuth 客户端凭据` | 没配 client | 看上面第 3 步 |
| `没有 YouTube 凭据` / token 刷新失败 | refresh_token 过期或被撤销 | 重跑 `auth` |
| `403 quotaExceeded` | 当天配额用完 | 等明天，或别再传测试视频 |
| `400 invalidVideo` | 格式不支持 | 转成 MP4（H.264/AAC） |
| 缩略图没生效 | 超过 2MB 或尺寸不对 | 压到 1280×720 / 2MB 以内 |

---

## 四、自检

```bash
npm run test:upload-youtube
```

用一个假的 YouTube 服务端跑通全流程（token 刷新 → 建会话 → 分块续传 →
缩略图 → 播放列表），**一次真实 API 都不碰**。
