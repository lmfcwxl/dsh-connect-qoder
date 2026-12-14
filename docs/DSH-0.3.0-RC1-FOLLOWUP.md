# DSH 0.3.0-rc.1 升级跟进调研 —— dsh-connect-qoder

> 调研日期：2026-12-14
> 宿主：DSH Desktop **`0.3.0-rc.1`**（`app.asar` 内 `@deepseek-ai/dsh*` 全部为
> `0.3.0-rc.1`，cordis `4.2.0`、schemastery `3.20.0`、pi-ai **`1.9.0`**）
> 插件：`@dmh2002/dsh-connect-qoder` **1.27.2 → 1.28.0**（本轮**改运行时代码**：
> 1 处类型必填字段 + 2 处 import 迁移）
> 上一轮：[`docs/DSH-0.2.2-RC5-FOLLOWUP.md`](DSH-0.2.2-RC5-FOLLOWUP.md)

---

## 零、结论摘要

**结论：不再支持 0.2.x，整包前移到 0.3 线。** 桌面端 0.3.0 的 Web/Desktop 客户端
运行时从 React 18.3 换成 **React 19.3**，两边无法共用一份 `@types/react` 声明，
所以 peer 下限直接抬到已发布的 `>=0.3.0-rc.1`、上限前移到 `<0.4.0-0`。

本轮**跨 6 个宿主发布**（0.2.3-alpha.1 → alpha.4、0.3.0-alpha.1、0.3.0-rc.1），
但逐条核对后只有三处真命中，且都不在业务逻辑里：

| 面 | 结论 | 所需动作 |
|---|---|---|
| `v0.2.3-alpha.2/react-19-client-runtime` | 🔴 **命中**：客户端跑 React 19.3，`JSX` 全局命名空间消失、`useRef` 必填参 | 只改清单（`react`/`react-dom` `^19.3.1`、`@types/react` `~19.3.3`）；`tsc` 零报错 |
| `@deepseek-ai/dsh-client-ui-settings-plugins` 退役 | 🔴 **命中**：npm 上停在 `0.2.2-rc.5`，0.3.0 安装里没有这个包 | 删 peer/dev/inject/externals/类型增强 5 处引用 |
| `v0.2.3-alpha.2/client-packages-dynamic-plugins` | 🟡 **半命中**：`ui-slots` 包根在 Node 里是空 Host 入口 | 测试里 `SlotCore` 改从 `/client` 取，并 alias 到包内 `src/client/index.ts`（浏览器 bundle 一 import 就调 `window.__ModuleLoader__.load`，Node 下必炸） |
| `ResolvedPiAiProviderProfile` 新增必填 `requestImageBudgetCount` | 🔴 **命中**（pi-ai 1.9.0 / dsh-llm-pi-ai 0.3.0） | 手工拼 profile 处补 `20`（宿主默认值，等价 0.75 MiB/图） |
| `v0.2.3-alpha.3/models-remote` | 🟢 不涉及 | 插件不走 `remote.models.catalog()`，模型目录自持 |
| `v0.2.3-alpha.2/general-settings-group-slots` | 🟢 不涉及 | 无 `settings.general.item` 注册 |
| `v0.2.3-alpha.3/session-panel-indicator-removed`、alpha.2/`session-panel-indicators` | 🟢 不涉及 | 未注册 panel indicator |
| `v0.2.3-alpha.4/exec-host-rename`、`session-data-*`、`session-store-package`、`agent-creation-registry`、`declarative-agent-config` | 🟢 不涉及 | 插件不碰会话 / agent / 执行主机 |
| `v0.2.3-alpha.2/factory-content-roots`、`list-item-roots`、`hoc-slot-children-outlet`、`slot-class-name-props`、`theme-standard-prop`、`responsive-standard-props` | 🟡 视觉待回归 | 源码无任何硬编码 `.dsh-*` 类名，风险集中在子选择器；需真机过一遍账号池/促销徽标/BusyOverlay |
| `v0.2.3-alpha.3/pi-ai-1-8-*`、alpha.4/`pi-ai-1-9-*` | 🟡 行为待实测 | 宿主 pi-ai 1.3.0 → 1.9.0：移除 22 个 chat 模型 ID、system role / 空工具列表 / 413 分类变更；夹具测试全绿，真机对话仍需一轮 |
| `v0.2.3-alpha.1/node-24-22-3` | 🟢 只影响开发机 | 宿主自带 Node 24；本仓库构建用 nvm v22.20.0 |

---

## 一、门禁：13 个 peer 为什么全被拒

0.3.0 启动时 `plugin_manager` 报 `incompatible-version`，未满足项是 13 个
`@deepseek-ai/dsh-*`：

```
>=0.1.7-rc.1 <0.2.0-0 || >=0.2.0-rc.1 <0.3.0-0
  || >=0.2.1-rc.1 <0.3.0-0 || >=0.2.2-rc.1 <0.3.0-0
```

上界 `<0.3.0-0` 把整条 0.3 线挡在门外 → 组合包被跳过（只打 stderr），
用户侧表现为「插件全部静默消失」。

改法见 [`tests/dsh-line.spec.ts`](../tests/dsh-line.spec.ts)：单支
`>=0.3.0-rc.1 <0.4.0-0`，并把「上界真的咬得住」「npm 语义与宿主门禁语义不同」
两组回归一并搬到 0.3 线。

---

## 二、实测环境

| 包 | 0.2.2-rc.5（上一轮） | **0.3.0-rc.1（本轮）** |
|---|---|---|
| `@deepseek-ai/dsh*` | 0.2.2-rc.5 | **0.3.0-rc.1** |
| `@deepseek-ai/cordis` | 4.1.0 | **4.2.0** |
| `@deepseek-ai/schemastery` | 3.19.0 | **3.20.0** |
| `@earendil-works/pi-ai` | 1.3.0 | **1.9.0** |
| 客户端 React | 18.3.1 | **19.3.1** |

---

## 三、改动清单（1.28.0）

1. **`package.json`**
   - 13 个 `@deepseek-ai/dsh-*` peer / dev 统一为 `>=0.3.0-rc.1 <0.4.0-0`；
   - 删除 `@deepseek-ai/dsh-client-ui-settings-plugins`（peer + dev + `dsh.client.inject`）；
   - `react` / `react-dom` → `^19.3.1`（`react-dom` 标 `optional`），
     `@types/react` → `~19.3.3`、`@types/react-dom` → `~19.3.0`；
   - 版本 1.27.2 → **1.28.0**。
2. **`pnpm-workspace.yaml`**：overrides 全部 0.3.0-rc.1，cordis 4.2.0、schemastery
   3.20.0、pi-ai 1.9.0；删除 settings-plugins 的 override。
3. **`src/adapter.ts`**：`REQUEST_IMAGE_BUDGETS` 补 `requestImageBudgetCount: 20`
   —— `ResolvedPiAiProviderProfile` 的新必填字段。宿主的 `resolveProfile` 会给默认值，
   但本插件是**手工拼 profile**，漏了不会抛错，只会让整条 Qoder 路由没有分摊基准。
4. **`src/client/index.tsx`**：删除 `import type {} from
   '@deepseek-ai/dsh-client-ui-settings-plugins/client'`（该包 0.3.0 已不存在）。
   配置入口自 1.18.0 起是 `settings.section`，本来就不依赖它。
5. **`tsdown.config.ts`**：`CLIENT_EXTERNALS` 去掉
   `@deepseek-ai/dsh-client-ui-settings-plugins/client`。
6. **`tests/model-label-seat.spec.tsx` / `tests/model-label-wiring.spec.tsx`**：
   `SlotCore` 从 `@deepseek-ai/dsh-client-ui-slots`（Node 下已是空 Host 入口）
   改为 `/client`。
7. **`vitest.config.ts`**：把该包 alias 到包内 `src/client/index.ts`
   （发布的 `/client` 是浏览器 CJS，import 即调 `window.__ModuleLoader__.load`），
   并 `server.deps.inline` 让 Vitest 转译它——与 DSH 仓库自己用 tsconfig paths
   指向源码的做法一致；类型仍走 `lib/types/client/index.d.ts`。

---

## 四、验收状态

| 项 | 结果 |
|---|---|
| `pnpm run typecheck`（0.3.0-rc.1 + React 19 类型） | ✅ 0 报错 |
| `pnpm run test` | ✅ 1508 passed / 17 skipped（0 failed） |
| `pnpm run build` | ✅ `lib/index.js` + `lib/client.js` 正常产出 |
| 宿主加载 | ✅ `include:dsh-connect-qoder` 在册、Config `status: schema` |
| 客户端注册 | ✅ `settings.section` 占位 `{ registrant: dsh-connect-qoder-client, id: dsh-connect-qoder, order: 30, active: true }` |
| **真机对话**（Qoder 模型跑一轮） | ⬜ 待做（宿主内该 provider 的目录/凭据都已就绪，但需人工发起） |
| 视觉回归（账号池 / 促销徽标 / BusyOverlay） | ⬜ 待做（DOM 根包装变化） |

---

## 五、待决策

- **README 的历史基线段（0.2.1/0.2.2-rc.1…rc.5）保留为历史**，不删除；只把
  「兼容性一览」那张表的范围行改成新的单支。
- **0.3.1-rc.x 出现时**：node-semver 标准语义下新补丁号的 rc 仍会被判 false
  （宿主门禁因 `includePrerelease` 会放行）。`UNGATED_PRERELEASES` 已把
  `0.3.1-rc.1` 记成可见待办。
