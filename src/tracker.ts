/**
 * 技能使用追踪器（框架通用版）
 *
 * 记录每次 dispatchSkills 调用的详细数据，并提供分析 API。
 * 用于优化技能配置：发现死技能、调整必用/可选标记、识别高频组合。
 *
 * 与项目版 tracker.ts 的关键区别：
 * - 使用 createTracker() 工厂模式，注入 registry API + config
 * - 不再直接导入 SKILL_REGISTRY 和 CORE_SKILL_PRIO_THRESHOLD
 * - 数据存储支持 Node.js 文件 / 浏览器 localStorage / 内存三层回退
 *
 * ESM/CJS 兼容说明：
 *   文件 I/O 实现在 Node.js 中使用 try-catch + require() 模式，
 *   因为 import.meta 环境下无法使用顶层 await 做同步文件操作。
 *
 * 使用示例：
 * ```ts
 * import { createTracker } from '@wxk723/skills-framework'
 * const tracker = createTracker(registry, config)
 * const overview = tracker.getUsageOverview()
 * console.log(overview.deadSkills)
 * ```
 */

import type { FrameworkConfig } from './config'
import type { RegistryAPI } from './registry-base'
import type { SkillDefinition, SkillMatchDetail, SkillUsageRecord, SkillUsageStats, TaskTrigger, TrackerConfig, UsageOverview } from './types'

// ==================== API 接口 ====================

export interface TrackerAPI {
  /** 配置追踪器 */
  configureTracker: (cfg: Partial<TrackerConfig>) => void
  /** 记录一次技能调度 */
  recordDispatch: (taskDescription: string, taskType: TaskTrigger | undefined, skills: SkillDefinition[]) => void
  /** 获取所有原始使用记录 */
  getUsageRecords: () => SkillUsageRecord[]
  /** 获取单个技能的使用统计 */
  getSkillStats: (skillId: string) => SkillUsageStats | undefined
  /** 获取所有技能的使用统计概览 */
  getUsageOverview: () => UsageOverview
  /** 获取按任务类型分组的技能使用热力图数据 */
  getTaskSkillHeatmap: () => Array<{
    taskType: string
    totalDispatches: number
    skillCounts: Array<{ skillId: string, skillName: string, count: number }>
  }>
  /** 清除所有追踪记录 */
  clearTracker: () => void
  /** 强制写持久化存储 */
  forcePersist: () => void
  /** 导出记录为 JSON 字符串 */
  exportRecordsToJson: () => string
  /** 从 JSON 字符串加载记录 */
  loadRecordsFromJson: (json: string) => void
  /** 导出 Markdown 格式使用报告 */
  exportUsageReport: () => string
  /** 简短表格格式统计 */
  getQuickStats: () => string
}

// ==================== 环境检测 ====================

const IS_NODE = typeof window === 'undefined'

const DEFAULT_FILE_PATH = '.usage-data.json'

const DEFAULT_TRACKER_CONFIG: Required<TrackerConfig> = {
  maxRecords: 500,
  storageKey: 'skill_usage_tracker',
  filePath: DEFAULT_FILE_PATH,
  enabled: true,
}

// ==================== 工厂函数 ====================

export function createTracker(
  registry: RegistryAPI,
  config: Pick<FrameworkConfig, 'coreSkillPrioThreshold' | 'tracker'>,
): TrackerAPI {
  const coreSkillPrioThreshold = config.coreSkillPrioThreshold

  // ==================== 内部状态 ====================

  let _config: Required<TrackerConfig> = { ...DEFAULT_TRACKER_CONFIG, ...config.tracker }
  let _records: SkillUsageRecord[] = []
  let _initialized = false
  let _dirty = false

  // ==================== Node.js 文件持久化 ====================

  const getNodeModules = (): { fs: any, path: any } | null => {
    try {
      /* eslint-disable ts/no-require-imports */
      const fs = require('node:fs')
      const path = require('node:path')
      /* eslint-enable ts/no-require-imports */
      return { fs, path }
    }
    catch {
      return null
    }
  }

  const resolveDataPath = (nodePath: any, nodeFs: any): string => {
    try {
      // eslint-disable-next-line ts/no-require-imports
      const { fileURLToPath } = require('node:url')
      const moduleDir = nodePath.dirname(fileURLToPath(import.meta.url))
      let dir = moduleDir
      while (!nodeFs.existsSync(nodePath.resolve(dir, 'package.json'))) {
        const parent = nodePath.dirname(dir)
        if (parent === dir) throw new Error('No project root')
        dir = parent
      }
      return nodePath.resolve(dir, _config.filePath)
    }
    catch {
      return nodePath.resolve(process.cwd(), _config.filePath)
    }
  }

  const loadFromFile = (): SkillUsageRecord[] => {
    try {
      const mods = getNodeModules()
      if (!mods) return []
      const { fs, path } = mods
      const filePath = resolveDataPath(path, fs)
      if (!fs.existsSync(filePath)) return []
      const raw = fs.readFileSync(filePath, 'utf-8')
      if (!raw) return []
      const parsed = JSON.parse(raw) as SkillUsageRecord[]
      return Array.isArray(parsed) ? parsed : []
    }
    catch {
      return []
    }
  }

  const saveToFile = (): void => {
    try {
      const mods = getNodeModules()
      if (!mods) return
      const { fs, path } = mods
      const filePath = resolveDataPath(path, fs)
      const dir = path.dirname(filePath)
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
      const trimmed = _records.slice(-_config.maxRecords)
      fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2), 'utf-8')
      _dirty = false
    }
    catch { /* 静默失败 */ }
  }

  const removeFile = (): void => {
    try {
      const mods = getNodeModules()
      if (!mods) return
      const { fs, path } = mods
      const filePath = resolveDataPath(path, fs)
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
    }
    catch { /* 静默失败 */ }
  }

  // ==================== 浏览器 localStorage 持久化 ====================

  const loadFromLocalStorage = (): SkillUsageRecord[] => {
    try {
      const raw = localStorage.getItem(_config.storageKey)
      if (!raw) return []
      const parsed = JSON.parse(raw) as SkillUsageRecord[]
      return Array.isArray(parsed) ? parsed : []
    }
    catch { return [] }
  }

  const saveToLocalStorage = (): void => {
    try {
      const trimmed = _records.slice(-_config.maxRecords)
      localStorage.setItem(_config.storageKey, JSON.stringify(trimmed))
    }
    catch {
      try {
        localStorage.removeItem(_config.storageKey)
        localStorage.setItem(_config.storageKey, JSON.stringify(_records.slice(-100)))
      }
      catch { /* 静默失败 */ }
    }
  }

  const removeFromLocalStorage = (): void => {
    try { localStorage.removeItem(_config.storageKey) }
    catch { /* 静默失败 */ }
  }

  // ==================== 统一持久化接口 ====================

  const loadFromStorage = (): SkillUsageRecord[] => {
    if (IS_NODE) return loadFromFile()
    return loadFromLocalStorage()
  }

  const saveToStorage = (): void => {
    if (IS_NODE) { saveToFile(); return }
    saveToLocalStorage()
  }

  const removeFromStorage = (): void => {
    if (IS_NODE) { removeFile(); return }
    removeFromLocalStorage()
  }

  // ==================== 初始化 ====================

  const ensureInit = (): void => {
    if (_initialized) return
    _records = loadFromStorage()
    _initialized = true
  }

  // ==================== 公开 API ====================

  const configureTracker = (cfg: Partial<TrackerConfig>): void => {
    _config = { ..._config, ...cfg }
    _initialized = false
    ensureInit()
  }

  const recordDispatch = (
    taskDescription: string,
    taskType: TaskTrigger | undefined,
    skills: SkillDefinition[],
  ): void => {
    if (!_config.enabled) return
    ensureInit()

    const record: SkillUsageRecord = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      taskDescription: taskDescription.slice(0, 80),
      taskType,
      matchedSkills: skills.map<SkillMatchDetail>(s => ({
        id: s.id,
        name: s.name,
        description: s.description,
      })),
    }

    _records.push(record)
    if (_records.length > _config.maxRecords) {
      _records = _records.slice(-_config.maxRecords)
    }
    _dirty = true

    if (IS_NODE) {
      saveToFile()
    }
    else {
      setTimeout(() => saveToLocalStorage(), 0)
    }
  }

  const getUsageRecords = (): SkillUsageRecord[] => {
    ensureInit()
    return [..._records]
  }

  const getSkillStats = (skillId: string): SkillUsageStats | undefined => {
    ensureInit()
    const allDefs = registry.getRegistry()
    const def = allDefs.find(s => s.id === skillId)
    if (!def) return undefined

    const matchRecords = _records.filter(r =>
      r.matchedSkills.map(s => s.id).includes(skillId),
    )
    const taskDist: Record<string, number> = {}
    for (const r of matchRecords) {
      const taskKey = r.taskType || 'unknown'
      taskDist[taskKey] = (taskDist[taskKey] || 0) + 1
    }

    return {
      skillId,
      skillName: def.name,
      description: def.description,
      matchCount: matchRecords.length,
      lastMatchedAt: matchRecords.length > 0
        ? Math.max(...matchRecords.map(r => r.timestamp))
        : undefined,
      taskDistribution: taskDist,
      required: false,
      priority: def.priority,
    }
  }

  const getUsageOverview = (): UsageOverview => {
    ensureInit()
    const allDefs = registry.getRegistry()
    const totalDispatches = _records.length

    let daysTracked = 0
    if (_records.length > 0) {
      const first = Math.min(..._records.map(r => r.timestamp))
      const last = Math.max(..._records.map(r => r.timestamp))
      daysTracked = Math.max(1, Math.ceil((last - first) / (1000 * 60 * 60 * 24)))
    }

    const skillStats: SkillUsageStats[] = allDefs.map(def => getSkillStats(def.id)!).filter(Boolean)
    skillStats.sort((a, b) => b.matchCount - a.matchCount)

    const deadSkills = skillStats.filter(s => s.matchCount === 0)
    const suggestPromote = skillStats.filter(s =>
      s.priority < coreSkillPrioThreshold
      && totalDispatches >= 5
      && s.matchCount / totalDispatches > 0.8,
    )
    const suggestDemote = skillStats.filter(s =>
      s.priority >= coreSkillPrioThreshold
      && totalDispatches >= 10
      && s.matchCount / totalDispatches < 0.3,
    )

    return { totalDispatches, daysTracked, skillStats, deadSkills, suggestPromote, suggestDemote }
  }

  const getTaskSkillHeatmap = (): Array<{
    taskType: string
    totalDispatches: number
    skillCounts: Array<{ skillId: string, skillName: string, count: number }>
  }> => {
    ensureInit()
    const allDefs = registry.getRegistry()
    const taskMap = new Map<string, SkillUsageRecord[]>()
    for (const r of _records) {
      const key = r.taskType || 'unknown'
      const list = taskMap.get(key) || []
      list.push(r)
      taskMap.set(key, list)
    }

    const result: Array<{
      taskType: string
      totalDispatches: number
      skillCounts: Array<{ skillId: string, skillName: string, count: number }>
    }> = []

    for (const [taskType, records] of Array.from(taskMap.entries())) {
      const skillCountMap = new Map<string, number>()
      for (const r of records) {
        for (const s of r.matchedSkills) {
          skillCountMap.set(s.id, (skillCountMap.get(s.id) || 0) + 1)
        }
      }
      const skillCounts = Array.from(skillCountMap.entries())
        .map(([skillId, count]) => {
          const def = allDefs.find(s => s.id === skillId)
          return { skillId, skillName: def?.name || skillId, count }
        })
        .sort((a, b) => b.count - a.count)

      result.push({ taskType, totalDispatches: records.length, skillCounts })
    }

    return result
  }

  const clearTracker = (): void => {
    _records = []
    _dirty = false
    removeFromStorage()
  }

  const forcePersist = (): void => {
    if (_dirty) saveToStorage()
  }

  const exportRecordsToJson = (): string => {
    ensureInit()
    return JSON.stringify(_records, null, 2)
  }

  const loadRecordsFromJson = (json: string): void => {
    const parsed = JSON.parse(json)
    if (Array.isArray(parsed)) {
      _records = parsed
      _initialized = true
      _dirty = false
    }
  }

  const exportUsageReport = (): string => {
    const overview = getUsageOverview()
    const lines: string[] = [
      '# 技能使用追踪报告',
      '',
      `> 生成时间: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
      `> 总调度次数: **${overview.totalDispatches}** 次，追踪天数: **${overview.daysTracked}** 天`,
      '',
      '## 📊 技能使用排行',
      '',
      '| 排名 | 技能 | 功能描述 | 匹配次数 | 占比 | 优先级 |',
      '|------|------|---------|---------|------|--------|',
    ]

    overview.skillStats.forEach((s, i) => {
      const rate = overview.totalDispatches > 0
        ? `${((s.matchCount / overview.totalDispatches) * 100).toFixed(1)}%`
        : '0%'
      const desc = s.description.length > 40 ? `${s.description.slice(0, 40)}...` : s.description
      lines.push(`| ${i + 1} | ${s.skillName} (\`${s.skillId}\`) | ${desc} | ${s.matchCount} | ${rate} | ${s.priority} |`)
    })

    if (overview.deadSkills.length > 0) {
      lines.push('', '## 🔴 从未使用的技能', '', '| 技能 | 功能描述 | 优先级 |', '|------|---------|--------|')
      for (const s of overview.deadSkills) {
        const desc = s.description.length > 50 ? `${s.description.slice(0, 50)}...` : s.description
        lines.push(`| ${s.skillName} (\`${s.skillId}\`) | ${desc} | ${s.priority} |`)
      }
      lines.push('', '> 💡 建议：如果这些技能长期不使用，考虑从注册表中移除。')
    }

    if (overview.suggestPromote.length > 0) {
      lines.push('', '## 🟡 建议提升为必用', '', '| 技能 | 功能描述 | 匹配次数 | 使用率 |', '|------|---------|---------|--------|')
      for (const s of overview.suggestPromote) {
        const rate = overview.totalDispatches > 0
          ? `${((s.matchCount / overview.totalDispatches) * 100).toFixed(1)}%`
          : '0%'
        const desc = s.description.length > 50 ? `${s.description.slice(0, 50)}...` : s.description
        lines.push(`| ${s.skillName} (\`${s.skillId}\`) | ${desc} | ${s.matchCount} | ${rate} |`)
      }
    }

    if (overview.suggestDemote.length > 0) {
      lines.push('', '## 🟢 建议降为可选', '', '| 技能 | 功能描述 | 匹配次数 | 使用率 |', '|------|---------|---------|--------|')
      for (const s of overview.suggestDemote) {
        const rate = overview.totalDispatches > 0
          ? `${((s.matchCount / overview.totalDispatches) * 100).toFixed(1)}%`
          : '0%'
        const desc = s.description.length > 50 ? `${s.description.slice(0, 50)}...` : s.description
        lines.push(`| ${s.skillName} (\`${s.skillId}\`) | ${desc} | ${s.matchCount} | ${rate} |`)
      }
    }

    return lines.join('\n')
  }

  const getQuickStats = (): string => {
    const overview = getUsageOverview()
    const lines: string[] = [
      `已追踪 ${overview.totalDispatches} 次调度 · ${overview.daysTracked} 天`,
      '',
    ]

    const top10 = overview.skillStats.slice(0, 10)
    if (top10.length === 0) {
      lines.push('暂无使用数据')
      return lines.join('\n')
    }

    const nameWidth = Math.max(8, ...top10.map(s => s.skillName.length))
    const descWidth = Math.max(6, ...top10.map(s => Math.min(s.description.length, 28)))
    lines.push(`| ${'技能'.padEnd(nameWidth)} | ${'功能描述'.padEnd(descWidth)} | 次数 | 使用率 |`)
    lines.push(`|${'-'.repeat(nameWidth + 2)}|${'-'.repeat(descWidth + 2)}|------|--------|`)

    for (const s of top10) {
      const rate = overview.totalDispatches > 0
        ? `${((s.matchCount / overview.totalDispatches) * 100).toFixed(0)}%`
        : '0%'
      const desc = s.description.length > descWidth ? `${s.description.slice(0, descWidth - 1)}…` : s.description
      lines.push(`| ${s.skillName.padEnd(nameWidth)} | ${desc.padEnd(descWidth)} | ${String(s.matchCount).padStart(4)} | ${rate.padStart(5)} |`)
    }

    return lines.join('\n')
  }

  return {
    configureTracker,
    recordDispatch,
    getUsageRecords,
    getSkillStats,
    getUsageOverview,
    getTaskSkillHeatmap,
    clearTracker,
    forcePersist,
    exportRecordsToJson,
    loadRecordsFromJson,
    exportUsageReport,
    getQuickStats,
  }
}
