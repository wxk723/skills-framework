/**
 * 注册表 API — 工厂函数，接收技能定义数组，返回查询/冲突检测
 *
 * 与项目 registry.ts 的区别：
 * - 不导入具体技能定义
 * - 接收 FrameworkConfig 中的 keywordTaskMap
 * - 使用 createRegistry() 工厂模式
 */

import type { FrameworkConfig } from './config'
import type { ExternalSkillInfo, SkillDefinition, SkillQueryOptions, TaskTrigger } from './types'
import { SkillLifecycle } from './types'

export interface RegistryAPI {
  /** 按 ID 查询 */
  getSkillById: (id: string) => SkillDefinition | undefined
  /** 按条件查询 */
  querySkills: (options?: SkillQueryOptions) => SkillDefinition[]
  /** 推断任务类型 */
  inferTaskType: (description: string) => TaskTrigger | undefined
  /** 精确触发词冲突检测 */
  detectTriggerConflicts: () => Array<{ keyword: string, skills: string[] }>
  /** 模糊触发词冲突检测 */
  detectFuzzyTriggerConflicts: () => Array<{ triggerA: string, skillA: string, triggerB: string, skillB: string, reason: 'substring' | 'edit-distance' }>
  /** 列出外部技能依赖 */
  listExternalSkills: () => ExternalSkillInfo[]
  /** 运行一致性检查 */
  runConsistencyChecks: () => void
  /** 使缓存失效 */
  invalidateIndex: () => void
  /** 获取原始注册表数组 */
  getRegistry: () => SkillDefinition[]
}

export function createRegistry(
  skillDefinitions: SkillDefinition[],
  config: Pick<FrameworkConfig, 'keywordTaskMap'>,
): RegistryAPI {
  // ==================== 索引构建 ====================

  let _index: ReturnType<typeof buildIndex> | null = null

  const buildIndex = () => {
    const byId = new Map<string, SkillDefinition>()
    const byCategory = new Map<string, SkillDefinition[]>()
    const byTask = new Map<string, SkillDefinition[]>()
    const duplicateDetector = new Map<string, number>()

    for (const s of skillDefinitions) {
      if (byId.has(s.id)) {
        const prevIdx = duplicateDetector.get(s.id) ?? 0
        console.error(
          `[skills:registry] ❌ 重复技能 ID "${s.id}"`
          + `（首次出现索引 ${prevIdx}，当前索引 ${skillDefinitions.indexOf(s)}）`,
        )
      }
      duplicateDetector.set(s.id, skillDefinitions.indexOf(s))
      byId.set(s.id, s)

      const cat = byCategory.get(s.category) ?? []
      cat.push(s)
      byCategory.set(s.category, cat)

      for (const t of s.applicableTasks) {
        const task = byTask.get(t) ?? []
        task.push(s)
        byTask.set(t, task)
      }
    }
    return { byId, byCategory, byTask }
  }

  const idx = () => _index ?? (_index = buildIndex())

  // ==================== 关键词索引 ====================

  let _keywordIndex: Map<string, TaskTrigger> | null = null

  const buildKeywordIndex = (): Map<string, TaskTrigger> => {
    const index = new Map<string, TaskTrigger>()
    for (const { keywords, task } of config.keywordTaskMap) {
      for (const kw of keywords) {
        const lower = kw.toLowerCase()
        if (!index.has(lower)) {
          index.set(lower, task)
        }
      }
    }
    return index
  }

  const getKeywordIndex = (): Map<string, TaskTrigger> =>
    _keywordIndex ?? (_keywordIndex = buildKeywordIndex())

  // ==================== 查询 API ====================

  const getSkillById = (id: string): SkillDefinition | undefined => idx().byId.get(id)

  const querySkills = (options: SkillQueryOptions = {}): SkillDefinition[] => {
    const sourceRegistry = options.registry ?? skillDefinitions
    let result: SkillDefinition[] = options.task
      ? (options.registry
          ? sourceRegistry.filter(s => s.applicableTasks.includes(options.task!))
          : Array.from(idx().byTask.get(options.task) ?? []))
      : Array.from(sourceRegistry)

    if (options.category)
      result = result.filter(s => s.category === options.category)
    if (options.phase)
      result = result.filter(s => s.phase === options.phase)
    if (options.keyword) {
      const kw = options.keyword.toLowerCase()
      result = result.filter(s =>
        s.triggers.some(t => t.includes(kw))
        || s.name.includes(kw)
        || s.description.includes(kw),
      )
    }
    if (options.tags?.length) {
      result = result.filter(s =>
        options.tags!.every(tag => s.tags?.includes(tag)),
      )
    }
    if (options.lifecycle) {
      result = result.filter(s => (s.lifecycle ?? SkillLifecycle.ACTIVE) === options.lifecycle)
    }

    return result.sort((a, b) => b.priority - a.priority)
  }

  const inferTaskType = (description: string): TaskTrigger | undefined => {
    const lower = description.toLowerCase()
    let bestMatch: { task: TaskTrigger, length: number } | undefined
    const index = getKeywordIndex()

    for (const [kw, task] of Array.from(index.entries())) {
      if (lower.includes(kw) && kw.length > (bestMatch?.length ?? 0)) {
        bestMatch = { task, length: kw.length }
      }
    }

    return bestMatch?.task
  }

  // ==================== 触发词冲突检测 ====================

  const detectTriggerConflicts = (): Array<{ keyword: string, skills: string[] }> => {
    const conflicts: Array<{ keyword: string, skills: string[] }> = []
    const triggerIndex = new Map<string, string[]>()

    for (const skill of skillDefinitions) {
      for (const trigger of skill.triggers) {
        const existing = triggerIndex.get(trigger)
        if (existing) {
          existing.push(skill.id)
        }
        else {
          triggerIndex.set(trigger, [skill.id])
        }
      }
    }

    triggerIndex.forEach((skillIds, keyword) => {
      if (skillIds.length > 1) {
        conflicts.push({ keyword, skills: skillIds })
      }
    })

    conflicts.sort((a, b) => b.skills.length - a.skills.length)

    if (conflicts.length > 0) {
      console.warn(
        `[skills] ⚠️ 检测到 ${conflicts.length} 个触发词冲突（同一关键词被多个技能使用）：`,
      )
      for (const c of conflicts) {
        console.warn(`  - "${c.keyword}" → ${c.skills.join(', ')}`)
      }
    }

    return conflicts
  }

  // ==================== 模糊触发词冲突检测 ====================

  const levenshtein = (a: string, b: string): number => {
    const m = a.length
    const n = b.length
    if (m === 0) return n
    if (n === 0) return m
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array.from({ length: n + 1 }, () => 0))
    for (let i = 0; i <= m; i++) dp[i][0] = i
    for (let j = 0; j <= n; j++) dp[0][j] = j
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] = a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
      }
    }
    return dp[m][n]
  }

  const detectFuzzyTriggerConflicts = (): Array<{
    triggerA: string
    skillA: string
    triggerB: string
    skillB: string
    reason: 'substring' | 'edit-distance'
  }> => {
    const fuzzyConflicts: Array<{
      triggerA: string
      skillA: string
      triggerB: string
      skillB: string
      reason: 'substring' | 'edit-distance'
    }> = []

    const skills = skillDefinitions

    for (let i = 0; i < skills.length; i++) {
      for (let j = i + 1; j < skills.length; j++) {
        for (const ta of skills[i].triggers) {
          for (const tb of skills[j].triggers) {
            if (ta === tb) continue

            const aLower = ta.toLowerCase()
            const bLower = tb.toLowerCase()

            if (aLower.includes(bLower) || bLower.includes(aLower)) {
              fuzzyConflicts.push({
                triggerA: ta,
                skillA: skills[i].id,
                triggerB: tb,
                skillB: skills[j].id,
                reason: 'substring',
              })
            }

            if (ta.length >= 2 && tb.length >= 2) {
              const dist = levenshtein(aLower, bLower)
              const shorter = Math.min(aLower.length, bLower.length)
              if (dist <= 1 && dist <= Math.ceil(shorter * 0.5)) {
                fuzzyConflicts.push({
                  triggerA: ta,
                  skillA: skills[i].id,
                  triggerB: tb,
                  skillB: skills[j].id,
                  reason: 'edit-distance',
                })
              }
            }
          }
        }
      }
    }

    if (fuzzyConflicts.length > 0) {
      console.info(
        `[skills] ℹ️ 检测到 ${fuzzyConflicts.length} 个模糊触发词冲突（子串包含或编辑距离 ≤ 1）：`,
      )
      for (const c of fuzzyConflicts) {
        console.info(`  - "${c.triggerA}"(${c.skillA}) ≈ "${c.triggerB}"(${c.skillB}) [${c.reason}]`)
      }
    }

    return fuzzyConflicts
  }

  // ==================== 外部技能验证 ====================

  const listExternalSkills = (): ExternalSkillInfo[] => {
    const result: ExternalSkillInfo[] = []

    const reverseDeps = new Map<string, string[]>()
    for (const skill of skillDefinitions) {
      for (const dep of skill.dependencies) {
        const list = reverseDeps.get(dep) ?? []
        list.push(skill.id)
        reverseDeps.set(dep, list)
      }
    }

    for (const skill of skillDefinitions) {
      if (skill.externalPath) {
        const hintText = skill.externalPath
        const pathMatch = hintText.match(/~(\/.+)|^(\/.+)/)?.[0]?.replace(/^~/, '')

        result.push({
          id: skill.id,
          name: skill.name,
          installHint: hintText,
          dependedBy: reverseDeps.get(skill.id) ?? [],
          externalPath: pathMatch,
        })
      }
    }

    return result
  }

  const runConsistencyChecks = (): void => {
    detectTriggerConflicts()
    detectFuzzyTriggerConflicts()

    const externalSkills = listExternalSkills()
    if (externalSkills.length > 0) {
      console.info(
        `[skills] ℹ️ 检测到 ${externalSkills.length} 个外部技能依赖：`,
      )
      for (const es of externalSkills) {
        const deps = es.dependedBy.length > 0
          ? `（被 ${es.dependedBy.join(', ')} 依赖）`
          : '（无内部依赖）'
        console.info(`  - ${es.id}: ${es.installHint} ${deps}`)
      }
      console.info('[skills] ℹ️ 外部技能需通过 npx skills add 单独安装，详见 AGENTS.md Quick Start')
    }
  }

  const invalidateIndex = (): void => {
    _index = null
    _keywordIndex = null
  }

  const getRegistry = () => skillDefinitions

  return {
    getSkillById,
    querySkills,
    inferTaskType,
    detectTriggerConflicts,
    detectFuzzyTriggerConflicts,
    listExternalSkills,
    runConsistencyChecks,
    invalidateIndex,
    getRegistry,
  }
}
