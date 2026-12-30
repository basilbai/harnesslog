# HarnessLog

> **已归档（2026-12-30）。** HarnessLog 在首次提交一天后归档：它把四个产品（本地会话查看器、回归 CI、脱敏分享、开放 trace 格式）塞进了一个定位，而真正做出来的部分——本地会话查看器——已经是拥挤赛道里的商品化功能。归档原因与复盘见 [docs/retrospective.md](docs/retrospective.md)。代码保留作为参考与作品集；下面的 README 保持原样。

**AI 编程 Agent 的飞行记录仪与回归 CI。**

[English](README.md) | [简体中文](README.zh-CN.md)

你同时用 Claude Code、Codex、OpenCode、DeepSeek Harness、OpenClaw、Hermes、Capy……Agent 每天都在干活，但没人说得清：每次会话到底做了什么、花了多少钱、为什么翻车、上周改的 `AGENTS.md` / Skills / Hooks 是变好还是变坏。

HarnessLog 把你正在用的各个 harness 的会话录进一个本地、开放的格式，然后把闭环补上：

- **Record（记录）** — 零配置发现本机会话；需要实时捕获时再装 hook/plugin。
- **See（看见）** — 本地 Web UI：统一时间线、工具调用、文件 diff、子 Agent 树、Token 与成本、上下文水位、循环与失败聚类、跨会话全文搜索。
- **Prove（证明）** — 把任意会话变成回归测试，在沙箱里跨 harness / 模型跑矩阵，接进 GitHub Actions：改 harness 之前先量一量。
- **Share（分享）** — 一条命令导出脱敏、可回放的 trace（自包含 HTML），贴进 PR、Issue 和社区。

> 状态：**pre-alpha**。Agent Trace Format 规范见 [docs/atf-v0.1.md](docs/atf-v0.1.md)；`hlog scan` 把本机 Claude Code 会话与导入的 Capy 会话记录写入 SQLite 索引，`hlog ui` 提供带搜索的本地时间线界面。

## 原则

1. **本地优先** — 只读本机会话文件；零遥测；云功能全部 opt-in。
2. **中立** — 不绑定厂商；每个 harness 都有适配器。
3. **开放格式** — Agent Trace Format（ATF），Agent 会话界的 HAR 文件。
4. **最小权限** — 默认只读；hook/plugin 由你显式开启。
5. **默认脱敏** — 离开本机之前，密钥与 PII 一律先脱敏。

## 已支持的 harness

| Harness | 数据来源 | 状态 |
|---|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` | `hlog scan` 适配器已实现 |
| Capy | 导出的会话 JSON，放在 `~/.capy/exports/` 或 `~/.harnesslog/imports/capy/` | 适配器已实现（导入） |
| Codex | `~/.codex/sessions/**/*.jsonl` | 仅发现路径，适配器待做 |
| OpenCode | `~/.local/share/opencode/opencode.db` | 已检测到，适配器待做 |
| Gemini CLI | `~/.gemini` | 已检测到，适配器待做 |

Capy 会话记录可以是 `thread.get`（带 `transcript`）的返回 JSON、公开 API `GET /api/v1/threads/{threadId}/messages` 的分页结果，或纯 transcript items 数组。每个线程存一个文件放进 `~/.harnesslog/imports/capy/`（或 `~/.capy/exports/`），`hlog scan` 会自动发现。

## 使用

```bash
npm install
npm --prefix ui install
npm run build                         # 编译 CLI 并构建 UI

node dist/cli.js scan                 # 汇总并写入 ~/.harnesslog/flight.db
node dist/cli.js scan --limit 10      # 最多扫描 10 个会话
node dist/cli.js scan --no-index      # 只打印汇总，不写索引
node dist/cli.js scan --force         # 强制重建未变更文件的索引
node dist/cli.js scan --json          # 机器可读输出
node dist/cli.js scan --root <dir>    # 扫描其他主目录

node dist/cli.js ui                   # 在 http://127.0.0.1:4318 启动本地 UI
node dist/cli.js ui --port 4400 --no-open
```

UI 只读、仅监听 `127.0.0.1`：左侧会话列表，右侧时间线（消息、工具调用/结果、错误、用量）、上下文增长图与 Token 构成，以及跨会话全文搜索（英文与中文）。事件按 200 条分页加载。

所有解析出的事件都通过 [`schema/atf-0.1.schema.json`](schema/atf-0.1.schema.json) 校验。

## 仓库结构

```
docs/
  atf-v0.1.md              Agent Trace Format 规范（草稿）
  roadmap.md               里程碑与 90 天计划
schema/
  atf-0.1.schema.json      ATF 事件流 JSON Schema
src/
  cli.ts                   CLI 入口（hlog / harnesslog）
  discover.ts              发现各 harness 的本机会话存储
  scan.ts                  解析、汇总、格式化并写入索引
  summarize.ts             共享的事件聚合逻辑
  store.ts                 SQLite 索引（sessions、events、FTS5 搜索）
  server.ts                本地只读 API + 静态 UI 服务
  types.ts                 ATF 事件类型
  atf.ts                   ATF 辅助函数（ID、截断、时间戳）
  adapters/
    claude-code.ts         Claude Code JSONL → ATF 事件
    capy.ts                Capy 会话记录 → ATF 事件
ui/                        Vite + React + Tailwind 本地 UI（构建到 ui/dist）
tests/                     vitest 测试 + 合成 fixture
```

## 开发

```bash
npm install
npm run build
npm test
node dist/cli.js --help
```

需要 Node.js >= 22.13（使用内置 `node:sqlite`）。

## 许可证

[Apache-2.0](LICENSE)
