# KeyFall 项目协作规范（AGENTS.md）

> 本项目遵循 Mao 的全局工作宪法（`~/.config/ai-core/rules/core-constitution.md`），已启用**罗马军团模式**。本文件仅记录本项目特有事实与不可变产品边界。

## 1. 项目概览
- **项目名称**：KeyFall（下落键帽盲打音游训练器）
- **GitHub 账号与远端**：`https://github.com/mao13811364454` · `origin` 已绑定 `https://github.com/mao13811364454/keyfall.git`（远端建仓与推送需经 Mao 明确授权）
- **核心定位**：面向希望在 **1–2 周熬过盲打肌肉记忆建立期** 的孩子与成人，以音游下落键帽形式提供极简、零门槛、高爽感的桌面端 Web 盲打训练体验（V1 轻装上线验证真实留存与付费意向，再决定 V2 深入原生买断版或词库/拼音关卡）。
- **审美基线**：参考 `xiaolai/type-review` 的极简屏幕键盘布局与主题克制感，叠加 **极简克制 + Apple 原生质感**（由 Vitruvius 主导 `.ai/ui-spec.md`）。
- **关键文档索引**：
  - 项目说明：`README.md`
  - 产品需求与 JTBD 立项备忘（永久源头，规划与审图必读）：`docs/product-brief.md`
  - 共享工作台（本地忽略）：`.ai/context.md`、`.ai/plan.md`、`.ai/ui-spec.md`、`.ai/reviews/`

## 2. 技术栈、前置依赖与常用命令
- **语言 / 框架**：Vite 6 + React 19 + TypeScript 5（`strict: true`）+ CSS Custom Properties / CSS Modules（纯前端静态 Web、零后端，可直接部署至 Cloudflare Pages / Vercel）
- **前置依赖（Prerequisites）**：Node.js `>= 20`、`pnpm`（本机基线已验证 `node v26.5.0`、`pnpm 12.6.0`）
- **安装依赖**：`pnpm install`
- **运行测试**：`pnpm test --run`（单次运行 Vitest；交互监视模式为 `pnpm test`）
- **静态检查 / 构建**：`pnpm typecheck`（`tsc --noEmit`）· `pnpm build`（纯静态产物输出至 `dist/`，不含 `preview.html`）· `pnpm dev` / `pnpm preview`

## 3. 本项目核心产品与工程不可变约束
- **键盘硬件兼容**：底部渲染统一 **60% 标准 ANSI 键盘**，自动识别 Mac / Windows 标注（`return/delete/⌘/⌥` vs `Enter/Backspace/Ctrl/Win/Alt`）并支持一键手动切换；**必须监听物理键码 `KeyboardEvent.code`**（兼容中文输入法开启状态），过滤长按 `event.repeat`，严禁将系统修饰键（`Cmd/Ctrl/Alt/Win/Tab`）作为下落键。
- **频率分层与双模式**：
  - **模式 1（分指域闯关，共 6 关，每关局尾 25% 渐隐盲打）**：第 1 关基准行含 `G / H`（`A S D F G H J K L ;` 共 10 键，前 25% 仅出 8 锚点键、25%–75% 加入 `G / H`、75%–100% 渐隐）→ 上排 → 下排 → 高频全贯通（26 字母 + `, .`）→ 数字与回删确认（`1–0` + `Backspace` + `Enter`）→ 常用标点认知（`; ' / - = [ ]`）。
  - **模式 2（高频极速挑战，1–9 级调速 + 第 10 级全程下落一半消失）**：严格锁定**第一层高频核心区**（默认 26 字母，可一键勾选加入 `, .` 或 `Space`）。
  - **零卡点切换**：全部 6 关与 1–10 级均可自由切换、无硬锁（首次默认进入模式 1 第 1 关）。
- **防二指禅与核心体验**：每局通过 **双手同时按下 `F+J` 归位发车**；按手指分区柔和配色同步标在键盘与下落键帽；精准垂直对齐目标键位下落（满足匀速反推 `spawnTime`、跑道安全高度、单目标高亮与防同列/同指冲突约束）、`Perfect / Good / Miss` 宽容判定、按错不断流、Web Audio 零依赖清脆音效（可静音）；纯简体中文 UI、键帽大写字母、主题跟随系统浅/深色（未知默认浅色）支持一键切换。
- **V1 范围红线**：**彻底纯单机**（零登录、零后端、零网络上报、纯 `localStorage` 本地记录：26 键熟练度热力图 + 14 天打卡格 + 首局对比，用户仅在自己电脑本地查看数据）；暂不做原生打包、账号、排行榜、支付、应用内埋点/问卷探针与英语/拼音词库。
- **跨模型协同与安全**：遵循全局宪法阈值与红队收敛纪律（收尾执行 `handoff`）；若需禁用跨模型外发，在项目根目录创建 `.ai/no-external` 即可（使用 `--separate-git-dir` 时须配合 `git config core.worktree`）。
