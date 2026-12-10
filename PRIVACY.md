# Privacy Policy / 隐私政策

**ColorTxt（彩读）**  
Last updated / 更新日期：2026-12-10

This document describes what data ColorTxt stores and when the app contacts the network. It is published to meet Windows Package Manager (WinGet) policy [1.5.1](https://learn.microsoft.com/windows/package-manager/package/windows-package-manager-policies#151) and to inform users.

本文说明彩读如何存储数据、何时出网，亦用于 WinGet 等分发渠道的隐私披露要求。

---

## English

### Summary

- ColorTxt is a **local-first** desktop reader. Books, notes, highlights, settings, and AI chat history are stored **on your device** by default.
- The developer **does not** operate ColorTxt accounts, ads, or product analytics/telemetry that phones home with your reading content.
- The app contacts the internet **only when you use features that require it** (or when you check for updates). Traffic goes to **services you configure or choose**, not to a ColorTxt-operated user-data cloud.
- API keys and similar secrets are stored **locally** (encrypted in an application secret vault), not uploaded to the developer.

### Data stored on your device

Typical local data includes (exact paths may vary by OS / portable mode):

- Opened books and related metadata (progress, bookmarks, notes, highlights, character cards, etc.)
- Application settings and UI preferences
- Optional WebDAV sync caches / packages you choose to sync
- AI-related local data (e.g. vector index / chat sessions under the AI data cache directory)
- Encrypted API keys in a local secret vault (not in plain text in config files)

Uninstalling the app or deleting its user-data directory removes this local data (except files you saved elsewhere yourself).

### When ColorTxt contacts the network

| Feature | When | What may leave the device | Destination |
| -------- | ---- | ------------------------- | ----------- |
| Book sources / Find Book | You search, browse, read online, or download via a source | Requests and content required by that source’s rules (URLs, cookies if used, downloaded text/covers, etc.) | Hosts defined by the book source (third-party sites) |
| Online dictionary | You look up a word with a network provider | The query term / language as required by the provider | e.g. Wiktionary / Wikipedia (as implemented) |
| Translation | You translate selection with a cloud or AI translator | Selected text and credentials for the chosen provider | The translation / AI endpoint you configured |
| AI Reading Assistant / embeddings / smart format / character tools | You enable AI and send requests | Prompts, retrieved book excerpts, tool payloads as needed for the request; API key to your endpoint | The chat / embedding / image API **you configured** |
| Cloud text-to-image | You generate portraits via a cloud backend | Prompts and API credentials | The image API you configured |
| Voice reading (cloud / Edge TTS) | You use a network TTS engine | Text (and credentials) required for synthesis | The TTS provider you chose (e.g. DashScope, MiniMax, MiMo, Volcengine, Microsoft Edge speech) |
| WebDAV | You configure and run sync | Files/settings you choose to upload or download | **Your** WebDAV server |
| Built-in embedding model download | You download a bundled local model | Model file download traffic | Model hosting used by the app (e.g. Hugging Face–related CDN as configured by the embedding stack) |
| App updates | You check for / download updates | Version check and installer download | GitHub Releases for this project (via electron-updater) |
| Proxy | You enable Settings → Proxy | Outbound main-process traffic is routed through **your** proxy | Your proxy host |

**Loopback** addresses such as `127.0.0.1` / `localhost` (local LM Studio, Ollama, A1111, ComfyUI, etc.) stay on your machine and are not sent through the app proxy.

Embedded browser / explicit book-source webView paths may follow separate networking rules; see in-app docs for details.

### What we do not do

- No ColorTxt developer account system for end users
- No advertising SDK
- No analytics/telemetry that reports your library or reading progress to the developer
- We do not sell your personal data

Third-party services you connect to (AI vendors, book sites, WebDAV hosts, TTS providers, etc.) have **their own** privacy policies. ColorTxt cannot control how those providers process data you send them.

### Children

ColorTxt is a general-purpose reader and is not directed at children. Do not submit children’s personal information to third-party services through the app.

### Changes

We may update this policy as the product changes. The “Last updated” date at the top will be revised; significant changes may also be noted in the project changelog.

### Contact

- GitHub Issues: <https://github.com/ssnangua/ColorTxt/issues>
- Email: <kainanhong@gmail.com>

---

## 中文

### 摘要

- 彩读是**本地优先**的桌面阅读器。书籍、笔记、高亮、设置与 AI 对话等默认保存在**本机**。
- 开发者**不**运营彩读用户账号、广告，也不收集用于产品分析的「遥测」把你的阅读内容回传到开发者。
- 仅在你使用需要联网的功能时（或检查更新时）出网；流量发往**你配置或选用的服务**，而不是彩读自建的用户数据云。
- API 密钥等敏感信息保存在本机（应用内加密保险库），不会上传到开发者服务器。

### 本机存储的数据

常见本地数据包括（路径随系统 / 便携模式可能不同）：

- 打开的书籍及相关元数据（进度、书签、划线笔记、高亮、角色卡等）
- 应用设置与界面偏好
- 你启用的 WebDAV 同步相关缓存 / 书包等
- AI 相关本地数据（如向量索引、按书会话，位于 AI 数据缓存目录）
- 加密存放的 API 密钥（不在配置文件中明文保存）

卸载应用或删除其用户数据目录可清除上述本地数据（你另行保存到别处的文件除外）。

### 何时会联网

| 功能 | 触发条件 | 可能离开本机的内容 | 发往何处 |
| ---- | -------- | ------------------ | -------- |
| 书源 / 找书 | 搜索、发现、在线阅读或下载 | 书源规则所需的请求与内容（URL、Cookie、正文/封面等） | 书源指定的第三方站点 |
| 联网词典 | 使用网络词源查词 | 查询词等提供商所需参数 | 如 Wiktionary / Wikipedia（以实际实现为准） |
| 翻译 | 使用云端或 AI 翻译 | 选中文本及对应凭证 | 你配置的翻译 / AI 接口 |
| AI 阅读助手 / 嵌入 / 智能排版 / 角色相关能力 | 启用 AI 并发起请求 | 提示词、检索到的书籍片段、工具所需载荷；以及发往该接口的 API Key | **你配置的**对话 / 嵌入 / 文生图等接口 |
| 云端文生图 | 使用云端后端生成立绘 | 提示词与 API 凭证 | 你配置的图像 API |
| 语音朗读（云端 / Edge TTS） | 使用需联网的 TTS | 合成所需文本（及凭证） | 你选择的 TTS 服务商 |
| WebDAV | 配置并执行同步 | 你选择同步的文件与设置 | **你的** WebDAV 服务器 |
| 下载内置嵌入模型 | 在设置中下载本地模型 | 模型文件下载流量 | 嵌入栈所使用的模型托管 / CDN |
| 应用更新 | 检查或下载更新 | 版本检测与安装包下载 | 本项目的 GitHub Releases |
| 代理 | 启用「设置 → 代理」 | 主进程出网经**你的**代理转发 | 你的代理主机 |

本机回环地址（如 `127.0.0.1` / `localhost` 上的 LM Studio、Ollama、A1111、ComfyUI 等）仍直连本机，不走应用代理。

显式书源 webView 等路径可能有单独网络行为，详见仓库开发文档。

### 我们不会做的事

- 不为终端用户提供彩读开发者侧账号体系
- 不内置广告 SDK
- 不把书库或阅读进度作为遥测上报给开发者
- 不出售你的个人数据

你所连接的第三方服务（AI 厂商、书源站点、WebDAV、TTS 等）有各自的隐私政策；你向其发送的数据如何处理，由该方负责，彩读无法控制。

### 联系方式

- GitHub Issues：<https://github.com/ssnangua/ColorTxt/issues>
- 邮箱：<kainanhong@gmail.com>
