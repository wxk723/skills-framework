/**
 * 会话追踪器（框架通用版）
 *
 * 管理会话隔离的技能使用记录。提取自项目版 record-cli.ts 的核心逻辑。
 *
 * 会话隔离机制：
 * - 会话标记：.session-id 文件（记录当前会话 ID）
 * - 数据文件：.usage-data-{sessionId}.json（每个会话独立文件）
 * - 首次调用自动创建会话，forceNew 强制开新会话
 *
 * 使用示例：
 * ```ts
 * import { createSessionTracker } from '@wxk723/skills-framework'
 *
 * const tracker = createSessionTracker({ dataDir: '/path/to/data' })
 * tracker.record('创建商品详情页面')
 * tracker.report()
 * ```
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// ==================== 类型定义 ====================

export interface SessionRecord {
  /** 任务描述 */
  description: string
  /** 记录时间戳 */
  timestamp: number
  /** 可选的任务类型 */
  taskType?: string
}

export interface SessionTrackerOptions {
  /** 数据存储目录（存放 .session-id 和 .usage-data-*.json） */
  dataDir: string
}

export interface SessionTrackerAPI {
  /** 获取当前会话 ID（无当前会话时返回 null） */
  getCurrentSessionId(): string | null
  /** 记录一条任务描述到当前会话，forceNew 强制开启新会话 */
  record(description: string, forceNew?: boolean): void
  /** 打印统计报告，allSessions 为 true 时汇总全部会话 */
  report(allSessions?: boolean): void
}

// ==================== 工厂函数 ====================

export function createSessionTracker(opts: SessionTrackerOptions): SessionTrackerAPI {
  const { dataDir } = opts
  const SESSION_FILE = resolve(dataDir, '.session-id')

  // ==================== 内部工具函数 ====================

  const generateSessionId = (): string =>
    `session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

  const getCurrentSessionId = (): string | null => {
    if (!existsSync(SESSION_FILE)) return null
    return readFileSync(SESSION_FILE, 'utf-8').trim() || null
  }

  const setSessionId = (id: string): void => {
    writeFileSync(SESSION_FILE, id, 'utf-8')
  }

  const getOrCreateSession = (forceNew = false): string => {
    const existing = getCurrentSessionId()
    if (existing && !forceNew) return existing
    const newId = generateSessionId()
    setSessionId(newId)
    return newId
  }

  const getUsageDataFile = (sessionId: string): string =>
    resolve(dataDir, `.usage-data-${sessionId}.json`)

  // ==================== record ====================

  const record = (description: string, forceNew = false): void => {
    const sessionId = getOrCreateSession(forceNew)
    const dataFile = getUsageDataFile(sessionId)

    // 加载现有记录
    let records: SessionRecord[] = []
    if (existsSync(dataFile)) {
      try { records = JSON.parse(readFileSync(dataFile, 'utf-8')) }
      catch { /* ignore */ }
    }

    // 追加新记录
    records.push({ description, timestamp: Date.now() })

    // 持久化
    if (!existsSync(dataDir)) {
      mkdirSync(dataDir, { recursive: true })
    }
    writeFileSync(dataFile, JSON.stringify(records, null, 2), 'utf-8')

    console.log(`[ai:record] 已记录到会话 ${sessionId.slice(-8)}: ${description}`)
  }

  // ==================== report ====================

  const report = (allSessions = false): void => {
    if (allSessions) {
      // 汇总所有会话
      const files = existsSync(dataDir)
        ? readdirSync(dataDir).filter(f => f.startsWith('.usage-data-') && f.endsWith('.json'))
        : []

      if (files.length === 0) {
        console.log('[ai:report] 暂无使用数据')
        return
      }

      let totalRecords = 0
      for (const file of files) {
        try {
          const data = JSON.parse(readFileSync(resolve(dataDir, file), 'utf-8'))
          totalRecords += Array.isArray(data) ? data.length : 0
        }
        catch { /* ignore */ }
      }

      console.log('[ai:report] 全部会话汇总')
      console.log(`  会话数: ${files.length}`)
      console.log(`  总记录: ${totalRecords}`)
    }
    else {
      // 当前会话报告
      const sessionId = getCurrentSessionId()
      if (!sessionId) {
        console.log('[ai:report] 暂无当前会话（先运行 ai:record）')
        return
      }

      const dataFile = getUsageDataFile(sessionId)
      if (!existsSync(dataFile)) {
        console.log(`[ai:report] 会话 ${sessionId.slice(-8)} 暂无使用数据`)
        return
      }

      let records: SessionRecord[] = []
      try { records = JSON.parse(readFileSync(dataFile, 'utf-8')) }
      catch { /* ignore */ }

      console.log(`[ai:report] 会话 ${sessionId.slice(-8)}`)
      console.log(`  记录数: ${records.length}`)
      if (records.length > 0) {
        console.log('  最近记录:')
        for (const r of records.slice(-5)) {
          const time = new Date(r.timestamp).toLocaleString('zh-CN')
          console.log(`    ${time} - ${r.description}`)
        }
      }
    }
  }

  // ==================== 返回 API ====================

  return {
    getCurrentSessionId,
    record,
    report,
  }
}
