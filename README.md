# lx04-dsh-plugin (`dsh-lx04`)

面向 **小米小爱触屏音箱 LX04 / 老爱桌面** 的独立 **纯 DeepSeek Harness（DSH）** 伴随插件。

> [!IMPORTANT]
> **这是纯 DSH 插件，不是 DSH 酒馆（DSH Tavern）插件。**
> 安装入口是 DSH 的 profile bundle（`dsh plugin --profile <name> add ...` / 设置 → 插件），扩展点是 Cordis 的 `ctx.systemPrompt` 与 `ctx.tools`，**不是**酒馆的 `ctx.tavern` / 「设置 → 酒馆插件」。

> [!WARNING]
> **当前状态：脚手架 / 原型（Scaffold / Prototype）**
> - 仓库内纯辅助能力（`SpeakerApkClient`、提示词/技能加载、TTS 分段预览、orb 状态映射）可用 `npm test` 在无 DSH 环境下自测。
> - 在真实运行中的 DSH profile 里自动加载 `index.mjs`、设置页改配置、以及和 LX04 端到端联调仍属下一步，不夸大已完成全量验证。
> - 严禁提交 API Key、Token、Cookie、固件或 APK。

## 相关仓库

| 仓库 | 职责边界 |
| :--- | :--- |
| **lx04-dsh-plugin（本仓库）** | 纯 DSH 伴随插件（`dsh-lx04` bundle：系统提示词段 + `lx04_*` tools + `:8876` 客户端）+ OneBot → 官方 DSH headless 临时试聊桥 |
| [lx04-grokbot-plugin](https://github.com/gundamff/lx04-grokbot-plugin) | Grok Bot 伴随支持仓库（本仓 DSH 桥复用其 `python/` 下的 OneBot 反向 WS 基类） |
| [lx04-astrbot-plugin](https://github.com/gundamff/lx04-astrbot-plugin) | AstrBot 侧伴随插件（能力对齐参考，平台不同） |
| [lx04-onebot](https://github.com/gundamff/lx04-onebot) | 音箱主体应用（Path B、PhoneBox、`:8876` 主动播报服务、OneBot、TTS） |
| [lx04-flash](https://github.com/gundamff/lx04-flash) | LX04 刷机与社区官改指南 |

## 纯 DSH 插件机制（本仓库依据）

依据官方文档 [Package and install a plugin](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish) 与 [Plugin configuration](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/config)，以及已安装的社区纯 DSH 插件形态（如 `dsh-pet` / `dsh-compact-suite` / `dsh-onebot-qq`）：

1. **Bundle**：`package.json` 声明 `dsh.bundle.patch`，指向 `cordis.patch.yml`。
2. **Patch**：顶层 YAML 数组；`insert` 挂载包名；**同 id 的顶层 `config` 行**提供默认可被设置页改写的配置（不要只把 config 塞进 insert 块内）。
3. **Host 入口**：`export const name` + `export const Config`（Schemastery）+ `export function apply(ctx, config)`。
4. **本插件用到的扩展点**（均有文档，不编造）：
   - `ctx.systemPrompt.section({ name, order, text, interpolate })`
   - `ctx.tools.register(defineTool({ ... }))`

## 安装（纯 DSH profile）

先安装并打开官方 [DeepSeek Harness](https://deepseek.com/harness/)。推荐 DSH `0.2.x`，Node `>= 22`。

### 方式 A：从 GitHub 装进指定 profile

```bash
dsh plugin --profile web add github:gundamff/lx04-dsh-plugin
```

若 pnpm ≥10 拦截 git 依赖的构建脚本，按 DSH 提示在该 profile 的 `pnpm-workspace.yaml` 允许构建后重试；本仓库当前是纯 JS 入口，一般无需 `prepare` 构建。

### 方式 B：本地 link 开发

```bash
dsh plugin --profile web add ./lx04-dsh-plugin
dsh --profile web --dump-config   # 应能看到 dsh-lx04 层
```

安装后重启 DSH（或按面板提示）。在 **设置 → 插件** 中应能看到 `dsh-lx04`，并可改：

- `speakerApkBaseUrl`：音箱 APK 地址，例如 `http://192.168.1.80:8876`
- `enableSpeakerSystemPrompt`：是否注入 4 寸音箱系统提示词（默认开）
- `ttsChunkChars`：`lx04_chunk` 预览分段上限

## 提供的工具（给模型调用）

| 工具 | 作用 | 目标 |
| :--- | :--- | :--- |
| `lx04_status` | 探测 `:8876/v1/health`，报告提示词/技能状态 | `GET /v1/health` |
| `lx04_speak` | 主动播报短句并拉起表情球 | `POST /v1/speak` |
| `lx04_show_orb` | 拉起并保持 `laoai-orb` | `POST /v1/show-orb` |
| `lx04_stop` | 停止播报 | `POST /v1/stop` |
| `lx04_chunk` | 预览情绪提示与 TTS 分段 | 本地纯函数 |

## OneBot → 官方 DSH headless 临时桥

如果希望让 `lx04-onebot`（Path B）**临时**把音箱语音轮次转给官方纯 DSH headless 试聊（而非修改或替代默认 AstrBot `:6200`），可使用本仓自带的 [`python/onebot_dsh_bridge.py`](python/onebot_dsh_bridge.py) 与 Windows 启动脚本 [`scripts/start_dsh_bridge.ps1`](scripts/start_dsh_bridge.ps1)。

- **调用目标**：官方纯 DSH headless CLI（`dsh --profile headless --permission-mode read-only --approval-policy never --json`），**不是** DSH Tavern（酒馆）。
- **依赖关系**：桥接脚本复用 `lx04-grokbot-plugin/python` 中的 OneBot v11 反向 WS 基类。请将 `lx04-grokbot-plugin` 检出到本仓同级目录（`../lx04-grokbot-plugin/python`），或通过环境变量 `LX04_GROKBOT_PYTHON` 显式指向该目录。
- **默认端口**：OneBot 反向 WS 默认监听 `ws://127.0.0.1:6203/ws`（不占用 AstrBot 常见的 `:6200` 与 Grok Bot 桥的 `:6201`）。
- **stdin 传提示词（避免 Windows 参数截断）**：首轮带音箱语音回复前缀（内含换行符），桥接脚本通过 `dsh ... -` 经由 **stdin** 喂入完整提示词与用户问题，避免 Windows `dsh.cmd` 在换行符处截断命令行参数导致模型收不到用户问题。
- **零硬编码密钥与路径**：通过环境变量提供本机路径，切勿提交密钥、本机配置或 `runtime/` 运行产物。

### 启动步骤（Windows PowerShell 示例，路径请替换为本机实际位置）

```powershell
# 1. 指定官方 DSH 可执行文件（必需）
$env:LX04_DSH_CMD = "<path-to-dsh>\dsh.cmd"

# 2. 可选：指定 DSH_HOME、同级之外的 lx04-grokbot-plugin/python 与代理
# $env:DSH_HOME = "<path-to-dsh-home>"
# $env:LX04_GROKBOT_PYTHON = "<path-to>\lx04-grokbot-plugin\python"
# $env:LX04_DSH_PROXY = "http://127.0.0.1:7890"

# 3. 启动桥（默认监听 ws://127.0.0.1:6203/ws）
.\scripts\start_dsh_bridge.ps1 -VerboseLog
# 或直接运行 Python：
# python python/onebot_dsh_bridge.py --port 6203 -v
```

### 临时接入与还原

1. 启动桥后，**临时**将本机 `lx04-onebot` 忽略配置中的 `onebot.reverse_ws_url` 指向 `ws://127.0.0.1:6203/ws` 进行试聊。
2. **试聊完成后请改回 `ws://127.0.0.1:6200/ws`（默认 AstrBot）**，并按 `Ctrl+C` 停止临时桥。
3. 与 AstrBot、Grok Bot 插件在同一套 Path B 音箱链路下的实测分阶段耗时对比（含 stdin 修复前参数截断故障复盘与修复后实测数据）见：[Path B 三种音箱对话后端分阶段耗时对比（2026-12-07）](https://github.com/gundamff/lx04-onebot/blob/main/docs/path-b-backend-latency-compare-20261207.md)。

## 与 AstrBot 插件的对齐 / 刻意留给下一步

对齐（能力意图一致，平台 API 不同）：

- 内置中文音箱系统提示词与 `skills/`
- `SpeakerApkClient` 直连老爱桌面 `:8876`
- 状态 / 播报 / 表情球 / 停止 / 分段预览

刻意未做（下一步）：

- 浏览器半侧（`exports["./client"]` + `dsh.client`）设置页自定义 UI
- 在 live DSH profile 内自动随会话回合播报（需在文档化的 `session/event` / `agent/*` 扩展点上实测后再接）
- 与 `dsh-onebot-qq` 等通道的联动策略
- 端到端实机长跑证明

## 本地测试（无需启动 DSH / 无需连接音箱）

```bash
npm test
```

只覆盖 `lib/` 辅助函数与 mock 的 `:8876` 客户端；不假装已在 DSH 里加载验证。

## 仓库结构

```text
lx04-dsh-plugin/
├── package.json                      # name=dsh-lx04；dsh.bundle.patch
├── cordis.patch.yml                  # 纯 DSH bundle 层
├── index.mjs                         # Cordis 宿主入口
├── lib/
│   ├── speaker-apk-client.mjs
│   └── prompts.mjs
├── prompts/system_speaker_zh.md
├── python/
│   └── onebot_dsh_bridge.py          # OneBot v11 (:6203) -> 官方 DSH headless 临时桥
├── runtime/
│   └── .gitkeep                      # 运行期缓存与 replies 目录占位（产物已 gitignore）
├── scripts/
│   └── start_dsh_bridge.ps1          # Windows 启动脚本（读环境变量，无硬编码密钥/路径）
├── skills/
│   ├── speaker-ux.md
│   └── proactive-speak.md
├── config/lx04-dsh.example.json
├── tests/
└── README.md
```

## 许可证状态

- **许可待定（License TBD）**：当前阶段暂不添加根目录 `LICENSE`（与同系列其它 lx04 仓一致）。
