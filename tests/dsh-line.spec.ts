import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { describe, expect, it } from 'vitest'

/**
 * Guard the declared DSH host line: the lower bound, the upper bound, and —
 * the part that actually matters — the fact that the upper bound BITES.
 *
 * 1.29.0 起本插件**只支持 0.4.x**：宿主 0.3 与 0.4 的客户端、LLM 与 pi-ai
 * 依赖线不同，开发树与打包产物只对着正在运行的 0.4.0-rc.1 编译和验证。
 * 下限直接抬到 `0.4.0-rc.1`，上限前移到 `<0.5.0-0`；0.3 的适配历史留在 1.28.0。
 *
 * 上界必须写成 `<0.5.0-0`（「0.5.0 线一个都不放」），写 `<0.5.0` 等于不挡任何
 * 东西：它只挡 GA，而 DSH 至今全部 tag 都是预发布，反而静默放行整条 0.5.0 预发布线。
 * 上界写错不会让任何构建或测试失败——用户侧表现为插件静默消失
 * （组合包被 `loadProfileDirectory` 跳过，只打到 stderr）。
 *
 * 这些用例读 `package.json` 而不是导入源码：要断言的是「发布出去的清单」，
 * `peerDependencies` 是给 shipped 门禁读的数据。
 */

const repoRoot = new URL('../', import.meta.url)

function manifest(): {
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  dsh?: { client?: { inject?: string[] } }
} {
  return JSON.parse(readFileSync(fileURLToPath(new URL('package.json', repoRoot)), 'utf8'))
}

/**
 * The declared range, in its **single-branch** form.
 *
 * 单支就够：`>=0.4.0-rc.1` 自带预发布比较符，于是整个 `0.4.0` 元组（rc.N、GA）
 * 都开闸。将来宿主发 `0.4.1-rc.1` 时，标准
 * 语义会把整个 `0.4.1` 元组挡在门外，那时才需要追加 `|| >=0.4.1-rc.1 <0.5.0-0`
 * 这一支——`UNGATED_PRERELEASES` 就是那张待办表。
 */
const LOWER_BOUND = '>=0.4.0-rc.1'
const UPPER_BOUND = '<0.5.0-0'
const DECLARED_RANGE = `${LOWER_BOUND} ${UPPER_BOUND}`

/**
 * Pre-releases that have actually been published for the 0.4 line, measured
 * with node-semver, not with intuition.
 */
const ADMITTED_PRERELEASES = [
  // 当前桌面宿主（2026-12-28 确认为这一版）。
  '0.4.0-rc.1',
  // 同元组的 GA 同样放行——rc 阶段不必为 rc 扭曲声明。
  '0.4.0',
]

/** Published, but deliberately outside the declared range. */
const EXCLUDED_PRERELEASES = [
  '0.1.7-rc.2', // 整条 0.1.7 线已放弃
  '0.2.0-rc.2',
  '0.2.1-rc.1',
  // 最后一条 0.2.x 宿主：1.27.x 支持它，1.28.0 起不再声明。
  '0.2.2-rc.5',
  '0.2.3-alpha.4',
  '0.2.9-rc.1',
  // 0.3.0 元组内的 alpha 早于下界 rc.1。
  '0.3.0-alpha.1',
  '0.3.0-rc.1',
  '0.3.0',
  '0.3.9',
  '0.4.0-rc.0',
  '0.5.0-rc.1', // 上界之外
]

/**
 * 已发布与否都不影响这里：它记录的是**已知局限**。
 *
 * `0.4.1-rc.1` 这类「新补丁号 + 预发布」在 node-semver 标准语义下没有分支覆盖
 * （宿主门禁因 `includePrerelease: true` 会放行）。这里用两条反向断言把它钉住：
 * 谁放宽了范围、或宿主改了语义，都会红。
 */
const UNGATED_PRERELEASES = ['0.4.1-rc.1']

/** pi-ai is a peer for the SAME reason but a DIFFERENT version line. */
const PI_AI = '@earendil-works/pi-ai'

function piAiRange(section: 'peerDependencies' | 'devDependencies'): string {
  const range = manifest()[section]?.[PI_AI]
  if (range === undefined) throw new Error(`${PI_AI} is not declared in ${section}`)
  return range
}

function dshPeers(section: 'peerDependencies' | 'devDependencies'): Array<[string, string]> {
  const deps = manifest()[section] ?? {}
  return Object.entries(deps).filter(
    ([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'),
  )
}

/**
 * Answer "does this range admit this version" with the **real** node-semver —
 * the same library npm/pnpm use to resolve peers.
 *
 * 这一点是必须的：本套件原先自带一个只认「两个比较符」的简易实现，它对
 * **预发布版本**的判断与 node-semver 不一致，于是把一条有缺陷的范围判成了绿的。
 */
function satisfiesRange(version: string, range: string): boolean {
  return semver.satisfies(version, range)
}

function declaredRange(): string {
  const ranges = new Set(dshPeers('peerDependencies').map(([, range]) => range))
  if (ranges.size !== 1) {
    throw new Error(`dsh-* peers disagree on their range: ${JSON.stringify([...ranges])}`)
  }
  const only = [...ranges][0]
  if (only === undefined) throw new Error('no dsh-* peer dependency declared')
  return only
}

describe('declared DSH host line', () => {
  it('declares every dsh package the plugin actually imports', () => {
    // 反向兜底：这套是源码真实 import 的那批（host 侧）。少一条意味着
    // 有人删声明却没删引用，或反之——两者都该当场发现。
    const names = dshPeers('peerDependencies').map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-attachment',
      '@deepseek-ai/dsh-host-webserver',
      '@deepseek-ai/dsh-llm',
      '@deepseek-ai/dsh-llm-pi-ai',
    ]))
  })

  it('declares the dsh client packages the bundle injects', () => {
    const names = dshPeers('devDependencies').map(([name]) => name)
    expect(names).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-slots',
    ]))
  })

  it('no longer references the retired settings-plugins package anywhere', () => {
    // 0.3.0 退役了 `@deepseek-ai/dsh-client-ui-settings-plugins`（npm 上停在
    // 0.2.2-rc.5，0.3.0-rc.1 根本没有这个包）。它还留在 peer / dev / inject
    // 任一处，都会让安装或客户端装配去找一个不存在的模块。
    const retired = '@deepseek-ai/dsh-client-ui-settings-plugins'
    expect(dshPeers('peerDependencies').map(([name]) => name)).not.toContain(retired)
    expect(dshPeers('devDependencies').map(([name]) => name)).not.toContain(retired)
    expect(manifest().dsh?.client?.inject ?? []).not.toContain(retired)
  })

  it('all dsh-* peer ranges are identical', () => {
    const ranges = new Set(dshPeers('peerDependencies').map(([, range]) => range))
    expect([...ranges]).toEqual([DECLARED_RANGE])
    // devDependencies 必须与 peer 同口径，否则仓库自身装依赖时会与发布出去的
    // 声明分叉（两处漂移过一次，故一并钉住）。
    const devRanges = new Set(dshPeers('devDependencies').map(([, range]) => range))
    expect([...devRanges]).toEqual([DECLARED_RANGE])
  })

  it('admits the 0.4.0 line', () => {
    for (const version of [...ADMITTED_PRERELEASES, '0.4.0-rc.2', '0.4.9']) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} must be admitted by ${declaredRange()}`,
      ).toBe(true)
    }
  })

  it('blocks the retired 0.2.x and 0.3.x lines', () => {
    for (const version of ['0.2.2-rc.5', '0.2.3-alpha.4', '0.2.9-rc.1', '0.2.9', '0.3.0-rc.1', '0.3.0', '0.3.9']) {
      expect(satisfiesRange(version, declaredRange()), version).toBe(false)
    }
  })

  it('keeps the deliberately excluded prereleases out', () => {
    for (const version of EXCLUDED_PRERELEASES) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} must NOT be admitted by ${declaredRange()}`,
      ).toBe(false)
    }
  })

  it('does not silently admit the line above the declared ceiling', () => {
    expect(satisfiesRange('0.5.0-0', declaredRange())).toBe(false)
    expect(satisfiesRange('0.5.0-rc.1', declaredRange())).toBe(false)
    expect(satisfiesRange('1.0.0-rc.1', declaredRange())).toBe(false)
  })

  it('host gate: admits every 0.4.x pre-release within the ceiling', () => {
    // 宿主门禁（`dsh-app-boot` 的 `unmetRequirements`）带 `{ includePrerelease: true }`，
    // 所以新补丁号的 rc 也能加载——这一点必须与 npm 语义分开钉住。
    const hostAdmits = (v: string): boolean =>
      semver.satisfies(v, declaredRange(), { includePrerelease: true })

    for (const version of ['0.4.0-rc.1', '0.4.0', '0.4.1-rc.1', '0.4.9-rc.99']) {
      expect(hostAdmits(version), `host gate must admit ${version}`).toBe(true)
    }
    // includePrerelease 放宽的是「预发布标签」，不是「主次版本」。
    expect(hostAdmits('0.3.0-rc.1')).toBe(false)
    expect(hostAdmits('0.5.0-rc.1')).toBe(false)
    expect(hostAdmits('1.0.0-rc.1')).toBe(false)
  })

  it('the two semver readings really differ — documented, not assumed', () => {
    // 把「npm 拒 / 宿主放行」这个差异钉成断言。若哪天宿主改用标准语义，
    // 这条会红，提醒我们重新评估 UNGATED_PRERELEASES 是否该升级成硬要求。
    const standard = (v: string): boolean => semver.satisfies(v, declaredRange())
    const host = (v: string): boolean =>
      semver.satisfies(v, declaredRange(), { includePrerelease: true })
    for (const version of UNGATED_PRERELEASES) {
      expect(standard(version), `${version}: npm must reject`).toBe(false)
      expect(host(version), `${version}: host gate must admit`).toBe(true)
    }
  })

  it('keeps the UNGATED prereleases out — each new patch line needs a deliberate branch', () => {
    // 这不是"希望它们被拒"，而是把「semver 的预发布悬崖无法静态覆盖任意 0.3.x rc」
    // 这个已知局限变成一条可见的待办：谁放宽了范围，谁就来改这张表并说明理由。
    for (const version of UNGATED_PRERELEASES) {
      expect(
        satisfiesRange(version, declaredRange()),
        `${version} 目前没有分支覆盖（预期如此）；若要开闸请在 package.json 追加 || >=0.4.N-rc.1 <0.5.0-0 并更新 UNGATED_PRERELEASES`,
      ).toBe(false)
    }
  })
})

/**
 * pi-ai 的 peer 范围：**另一条版本线，单独守**。
 *
 * 0.2.1-rc.1 宿主把 pi-ai 从 0.85 换成了 **1.x**（`dsh-llm-pi-ai` 的 dependencies
 * 是 `^1.1.0`）。0.3.0-rc.1 宿主实测装的是 **1.9.0**。旧范围 `>=0.85.0 <0.88.0`
 * 对 1.x **判 false**，而 1.x 恰好改了上下文契约（见 `pi-ai-runtime.ts` 的
 * `generationOf`）——声明错与行为错是同一个版本切换的两面，所以两条都要钉。
 *
 * 与 dsh-* 不同，pi-ai **没有**预发布悬崖：`>=1.0.0` 直接覆盖整条 1.x GA，
 * 无需逐补丁枚举。
 *
 * 这里刻意**不用** `>=1.0.0-0`：那个写法会把 `1.0.0-rc.1` 这类预发布也放进来，
 * 而 1.x 的上下文契约只在已发布的 GA 上实测过（见 `generationOf`）。实测对比：
 *   `>=1.0.0-0 <2.0.0` → 1.0.0-rc.1 **ADMIT**（不要）
 *   `>=1.0.0   <2.0.0` → 1.0.0-rc.1 reject（要这个）
 */
describe('declared pi-ai line', () => {
  it('peer and dev declare the identical range', () => {
    expect(piAiRange('devDependencies')).toBe(piAiRange('peerDependencies'))
  })

  it('admits the whole 0.85 legacy line', () => {
    for (const version of ['0.85.0', '0.85.1', '0.87.1']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(true)
    }
  })

  it('admits the 1.x major the 0.3 and 0.4 hosts ship', () => {
    // 回归：旧范围 `<0.88.0` 把整条 1.x 判 false。
    for (const version of ['1.0.0', '1.0.2', '1.1.0', '1.3.0', '1.9.0', '1.11.0', '1.99.0']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(true)
    }
  })

  it('still blocks the next major', () => {
    for (const version of ['2.0.0', '2.0.0-rc.1', '2.1.0']) {
      expect(satisfiesRange(version, piAiRange('peerDependencies')), version).toBe(false)
    }
  })

  it('does not promise prerelease 1.x builds whose context contract is unverified', () => {
    // `generationOf` 把 `1.x.y-*` 都读作 1.x（预发布不改主次版本），但这里刻意
    // 只承诺已实测的 GA：1.1.0-beta.1 这类不给装。
    expect(satisfiesRange('1.1.0-beta.1', piAiRange('peerDependencies'))).toBe(false)
    expect(satisfiesRange('1.0.0-rc.1', piAiRange('peerDependencies'))).toBe(false)
  })

  it('keeps the 0.85 lower bound honest (0.84 has the pre-normalize bug)', () => {
    expect(satisfiesRange('0.84.0', piAiRange('peerDependencies'))).toBe(false)
    expect(satisfiesRange('0.88.0', piAiRange('peerDependencies'))).toBe(false)
  })
})
