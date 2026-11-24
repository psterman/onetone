# Lookon Fixed Hosts（商店候选包）

与 `extensions/lookon` **并行**的实验包：代码同源，但 **去掉** `optional_host_permissions: ["*://*/*"]`，只保留固定 `host_permissions` 列表。

原版 Lookon **未改动**，可继续侧载使用。

## 和完整版的差异

| | 完整版 Lookon | 本包 Fixed Hosts |
|--|---------------|------------------|
| 名称 | Lookon | Lookon Fixed Hosts |
| 版本 | 0.10.14 | 0.10.14.1 |
| `*://*/*` | 有（optional） | **无** |
| 固定主机列表 | 有 | 有（相同） |
| 按站/全网授权静默读 | 有 | **无** |
| Jina / freemodel / 过目桥 | 有 | 有 |
| 当前页 `activeTab` 解读 | 有 | 有 |

## 侧载（建议与完整版二选一）

两个扩展都会往过目页注 bridge，**不要同时启用**。

1. 若已加载完整版 Lookon：先在 `chrome://extensions` **禁用或移除**
2. 「加载已解压的扩展程序」→ 选本目录 `extensions/lookon-fixed-hosts`
3. 点图标打开侧栏，确认标题为 Fixed Hosts

## 打 zip 看商店提示

在仓库根目录：

```powershell
Compress-Archive -Path extensions\lookon-fixed-hosts\* -DestinationPath artifacts\lookon-fixed-hosts-0.10.14.1.zip -Force
```

把该 zip 丢进 Chrome 开发者后台「上传新版本 / 打包」对照：应不再因 `*://*/*` 报宽泛全网，但仍可能提示「涉及主机权限」（固定列表）。

## 预期体验

- 过目 AI 栏 + Kilo/Pollinations 等：**仍可用**
- 公开文 Jina 抽得动：**仍可静默**
- 反爬/登录墙、Jina 失败：**不能再「允许读取该站」**，需打开原文点工具栏，或换回完整版 Lookon
