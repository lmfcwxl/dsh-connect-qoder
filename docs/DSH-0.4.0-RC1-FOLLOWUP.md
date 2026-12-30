# DSH 0.4.0-rc.1 升级跟进调研 —— dsh-connect-qoder

> 调研与适配日期：2026-12-28
> 宿主：DSH Desktop `0.4.0-rc.1`（`app.asar` 内 `@deepseek-ai/dsh*` 为 `0.4.0-rc.1`，
> cordis `4.3.0`、schemastery `3.21.0`、pi-ai `1.11.0`）
> 插件：`@dmh2002/dsh-connect-qoder` **1.28.0 → 1.29.0**
> 上一轮：[`docs/DSH-0.3.0-RC1-FOLLOWUP.md`](DSH-0.3.0-RC1-FOLLOWUP.md)

## 结论

**宿主升级到 0.4.0-rc.1 后，整包被兼容门禁提前跳过；不是模型、PAT、账号池或网络故障。**
1.28.0 的 12 个 `@deepseek-ai/dsh-*` peer 都声明 `>=0.3.0-rc.1 <0.4.0-0`，而清单
没有单独的 `engines.dsh`，宿主逐项检查 peer 后返回 `incompatible-version`，
`rows: []`。因此宿主里没有 Qoder 行、没有设置页、没有心跳；任何账号配置都不会被加载。

## 核对过的升级表面

实际运行的是 0.4.0-rc.1，不是 `~/.dsh/dsh-runtimes` 里残留的旧 `desktopVersion` 文本。
以 `plugin_manager.list_bundles` 的 `runtimeVersion`、运行安装目录中的包清单和
实际安装的开发依赖为准。

| 表面 | 结论 |
| --- | --- |
| 版本声明 | 命中。host peer 上界全在 `<0.4.0-0`，没有 `engines.dsh` 覆盖判定 |
| `v0.4.0-alpha.2/cordis-std-timer` | 不涉及。插件只注入 `llm`、`settings` 以及客户端 `slots`、`locale`，不注入 `timer` 也不用 `ctx.timer` |
| `v0.4.0-alpha.1/cordis-event-options` | 不涉及。源码没有 `ctx.on(..., true)` / `ctx.once(..., true)` 的布尔第三参 |
| `v0.4.0-alpha.3/llm-type-map-declarations` | 不涉及。插件不从 `@deepseek-ai/dsh-llm` 根入口做 `declare module` 增强 |
| `v0.4.0-alpha.1/pi-ai-1-11-model-catalog` | 目录条目变化只影响内置提供商；本插件经 `PiAiAdapter` 接自有 Qoder 模型，类型检查与全量测试在 pi-ai 1.11.0 下通过 |
| Host LLM / webserver / 客户端 slots、设置与渲染 | 用 0.4.0-rc.1 实际类型重新编译，无类型错误；全量组件、注册、路由和适配器测试通过 |

`@deepseek-ai/dsh-llm` 的根入口导出、pi-ai 的 provider/stream 适配面并非本轮文档列出的
明确破坏项；仍以实际 0.4 类型检查与安装后的实机加载为准，不把「通过了测试」扩大成对所有
宿主运行路径的保证。

## 改动

1. `package.json`：版本 1.29.0；12 个 DSH peer 与对应开发依赖统一为
   `>=0.4.0-rc.1 <0.5.0-0`；`files` 收录本文。
2. `pnpm-workspace.yaml`：overrides 对齐 0.4.0-rc.1、cordis 4.3.0、schemastery 3.21.0、
   pi-ai 1.11.0；`pnpm-lock.yaml` 由安装重新生成。
3. `tests/dsh-line.spec.ts`：接受 0.4.0-rc.1 与 0.4.0；拒绝 0.3.x、0.5.x；保留 npm
   标准语义与宿主门禁语义的差异测试，待办示例前移到 `0.4.1-rc.1`。
4. 运行时代码未改：在本轮兼容范围内没有需要迁移的导入或接口调用。

## 验证

| 项 | 结果 |
| --- | --- |
| 旧清单下运行新门禁测试 | 6 failed / 11 passed，证实旧声明确实挡住 0.4 |
| `pnpm run typecheck` | 宿主与客户端均 0 报错（真实 0.4.0-rc.1 类型） |
| `pnpm test` | 66 files passed / 2 skipped；1508 passed / 17 skipped |
| `pnpm run build` | ESM host 与 CJS client 均构建成功 |
| `plugin_manager.install_bundle` | `applied`、`changed: true`、`enabled: true`；profile 依赖从 1.28.0 指向 1.29.0 本地包 |
| `list_bundles`（安装后） | Qoder 1.29.0：`enabled: true`、`installed: true`，有 `dsh-connect-qoder` row，`error` 消失 |
| `list_plugins`（安装后） | `include:dsh-connect-qoder`，`enabled: true`，`fiberPhase: "active"` |
| 宿主配置投影 | `include:dsh-connect-qoder` 的 Config `status: "schema"` |
| 客户端槽位 | `settings.section` 的 occupant：registrant `dsh-connect-qoder-client`、id `dsh-connect-qoder`、order 30、`active: true` |
| 运行心跳 | `pluginVersion: "1.29.0"`、`registeredAt` 为安装完成时刻、PID 存活 |
| 安装副本一致性 | `lib/index.js`、`lib/client.js`、共享构建块哈希与工作区构建一致 |

未执行真实对话或签到请求；只验证加载、配置与前端注册恢复，不把未实测的对话可用性
写成通过。安装过程未改写 profile 中已有的 Qoder PAT、账号选择和模型偏好。

## 与先前「积分查询失败」的关系

本次整包未加载是宿主版本门禁问题。此前对话正常但积分/活动显示凭据被拒，是另一条
运行期令牌生命周期问题，需在插件恢复加载后单独核验，不能把本次安装恢复当作该缺陷的修复。
