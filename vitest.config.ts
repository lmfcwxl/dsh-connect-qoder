import { mkdtempSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * 测试绝不能碰真实的 DSH home。
 *
 * 参考：dingminhua/dsh-connect-workbuddy（MIT，Copyright (c) 2026 LaoDing）
 *   —— 同款隔离。本插件会在 `$DSH_HOME` 下写宿主心跳、vault 账号文件与账号池
 *   测量文件；污染开发者真实 profile（或被文件沙箱拦下）都会让结果失去意义。
 */
const isolatedHome = mkdtempSync(join(tmpdir(), 'dsh-connect-qoder-test-'))

/**
 * 由 home 派生的路径也必须隔离，而不只是 `DSH_HOME`。
 *
 * `HOME` / `USERPROFILE` 覆盖 `os.homedir()`（POSIX vs Windows），
 * `LOCALAPPDATA` / `APPDATA` 覆盖 Windows 分支，`XDG_CONFIG_HOME` 覆盖 Linux
 * 分支。即使在用不到它们的平台上也都设上，让同一份配置服务所有 runner ——
 * 这样「环境里恰好有什么账号」这类环境依赖的假通过，会变成真正的断言。
 */
const isolatedEnv = {
  DSH_HOME: isolatedHome,
  HOME: isolatedHome,
  USERPROFILE: isolatedHome,
  LOCALAPPDATA: join(isolatedHome, 'AppData', 'Local'),
  APPDATA: join(isolatedHome, 'AppData', 'Roaming'),
  XDG_CONFIG_HOME: join(isolatedHome, '.config'),
}

/**
 * Mirror the build-time constants `tsdown.config.ts` injects, read from the same
 * `package.json`.
 *
 * Without this the browser half would fall back to its literal default under
 * test — and a test asserting the configuration-slot keys would then happily
 * pass against a name that no longer matches the installed package, which is
 * precisely the failure mode this guards (the card rendered nothing because its
 * slots were keyed by the old unscoped name).
 */
const PACKAGE = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { name: string, version: string }

/**
 * `@deepseek-ai/dsh-client-ui-slots` 自 DSH 0.2.3-alpha.2 起是**浏览器**动态插件包：
 * 包根在 Node 里是空的 Host 入口，`./client` 是预打包的 CJS，import 时立刻调用
 * `window.__ModuleLoader__.load(...)`。所以 Node 测试要么拿不到 `SlotCore`
 * （根导入），要么一 import 就炸（`/client` 导入）。
 *
 * 需要真实现的测试（`model-label-seat` / `model-label-wiring` 用真的 `SlotCore`
 * 模拟宿主账本）改跑这个包的 TypeScript 源码 —— 与 DSH 仓库自己用 tsconfig
 * paths 指到 `src/client/index.ts` 的做法一致。类型仍走发布的
 * `lib/types/client/index.d.ts`，不受影响。
 */
const slotsClientSource = createRequire(import.meta.url)
  .resolve('@deepseek-ai/dsh-client-ui-slots/package.json')
  .replace(/package\.json$/, 'src/client/index.ts')

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@deepseek-ai\/dsh-client-ui-slots(\/client)?$/, replacement: slotsClientSource },
    ],
  },
  define: {
    __DSH_QODER_VERSION__: JSON.stringify(PACKAGE.version),
    __DSH_QODER_PACKAGE_NAME__: JSON.stringify(PACKAGE.name),
  },
  test: {
    setupFiles: ['./tests/setup-per-file-home.ts'],
    // `.tsx` entries are component tests that mount the real QoderCard under
    // jsdom (see tests/card-render.spec.tsx). They opt into the DOM via a
    // `@vitest-environment jsdom` docblock so every other file stays on the
    // plain node environment — jsdom is a dev-only dependency and must never
    // leak a `window` into tests that assert host-side behaviour.
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    environment: 'node',
    env: isolatedEnv,
    // The aliased `dsh-client-ui-slots` source lives inside node_modules; Vitest
    // must transform it instead of treating it as an external dependency.
    server: { deps: { inline: [/dsh-client-ui-slots/] } },
    // Windows runner 冷启动 PowerShell 很慢（host-heartbeat 的
    // `processStartTimeMs` 在 Windows 上会 shell out），给心跳测试留足余量；
    // macOS/Linux 上每个用例仍远快于 1 秒。
    testTimeout: 30_000,
  },
})
