/**
 * 技能健康检查工厂
 *
 * 自包含健康检查：基于技能定义数组 + 文件系统检查，
 * 替代项目侧 health-cli.ts 中的内联检查逻辑。
 *
 * 检查维度：
 * - 定义质量：版本号/反模式/示例/触发词/任务匹配
 * - 依赖一致性：所有依赖 ID 是否在注册表中存在
 * - PD 约束：定义文件行数 ≤ pdMaxLines
 * - MDPD 约束：生成的 SKILL.md 行数 ≤ pdMaxLines
 * - 规则文件：ruleReference 指向的文件是否存在
 */

import type { SkillDefinition, SkillHealthStatus } from './types'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isActiveSkill, SkillLifecycle } from './types'

// ==================== 接口定义 ====================

/** 健康检查问题 */
export interface HealthIssue {
  skillId: string
  message: string
  severity: 'error' | 'warning' | 'info'
}

/** 健康检查工厂选项 */
export interface HealthCheckerOptions {
  /** 技能定义源文件目录（用于 PD 检查和 ruleReference 解析） */
  defsDir: string
  /** 生成的 SKILL.md 输出目录（用于 MDPD 检查） */
  skillsDir: string
  /** PD 约束最大行数 */
  pdMaxLines: number
  /** 生命周期状态 → 显示标签映射 */
  lifecycleLabels: Record<SkillLifecycle, string>
  /** 所有技能定义数组 */
  allSkills: SkillDefinition[]
}

/** 健康检查 API */
export interface HealthCheckerAPI {
  /** 构建所有技能的健康状态行 */
  buildStatusRows(): SkillHealthStatus[]
  /** 收集所有健康问题 */
  collectIssues(): HealthIssue[]
  /** 打印健康检查报告到控制台 */
  printReport(issues: HealthIssue[], statusBySkill: SkillHealthStatus[]): void
}

// ==================== 工厂函数 ====================

/**
 * 创建技能健康检查器
 *
 * 所有路径和配置均通过 opts 注入，不依赖任何项目特定文件。
 */
export function createHealthChecker(opts: HealthCheckerOptions): HealthCheckerAPI {
  const { defsDir, skillsDir, pdMaxLines, lifecycleLabels, allSkills } = opts

  // ==================== 辅助函数 ====================

  /** 获取技能定义文件路径 */
  const getDefFilePath = (skill: SkillDefinition): string =>
    resolve(defsDir, skill.category, `${skill.id}.ts`)

  /** 获取生成的 SKILL.md 文件路径 */
  const getMdFilePath = (skill: SkillDefinition): string =>
    resolve(skillsDir, skill.category, skill.id, 'SKILL.md')

  /** 安全读取文件行数，失败返回 -1 */
  const safeReadLineCount = (filePath: string): number => {
    if (!existsSync(filePath)) return -1
    try {
      return readFileSync(filePath, 'utf-8').split('\n').length
    } catch {
      return -1
    }
  }

  // ==================== buildStatusRows ====================

  const buildStatusRows = (): SkillHealthStatus[] => {
    const idSet = new Set(allSkills.map(s => s.id))

    return allSkills.map(skill => {
      // PD 检查：定义文件行数
      let pdOk = true
      const defFilePath = getDefFilePath(skill)
      const defLines = safeReadLineCount(defFilePath)
      if (defLines > 0) {
        pdOk = defLines <= pdMaxLines
      }

      // MDPD 检查：生成的 SKILL.md 行数
      let mdPdOk = true
      const mdFilePath = getMdFilePath(skill)
      const mdLines = safeReadLineCount(mdFilePath)
      if (mdLines > 0) {
        mdPdOk = mdLines <= pdMaxLines
      }

      return {
        id: skill.id,
        name: skill.name,
        lifecycle: skill.lifecycle ?? SkillLifecycle.ACTIVE,
        ver: !!skill.version,
        verNum: skill.version ?? '-',
        anti: !!(skill.antiPatterns && skill.antiPatterns.length > 0),
        eg: !!(skill.examples && skill.examples.length > 0),
        depsOk: skill.dependencies.every(d => idSet.has(d)),
        ruleFileOk: !skill.ruleReference || existsSync(resolve(defsDir, skill.ruleReference)),
        deprecated: !!skill.deprecated,
        pdOk,
        mdPdOk,
        ioOk: !!(skill.inputs && skill.inputs.length > 0),
        globsOk: !!(skill.globs && skill.globs.length > 0),
        tagsOk: !!(skill.tags && skill.tags.length > 0),
      }
    })
  }

  // ==================== collectIssues ====================

  const collectIssues = (): HealthIssue[] => {
    const issues: HealthIssue[] = []
    const idSet = new Set(allSkills.map(s => s.id))

    for (const skill of allSkills) {
      // 版本号检查
      if (!skill.version) {
        issues.push({ skillId: skill.id, message: '缺少版本号（.ver()）', severity: 'warning' })
      }

      // 反模式检查
      if (!skill.antiPatterns?.length) {
        issues.push({ skillId: skill.id, message: '缺少反模式（.anti()）', severity: 'warning' })
      }

      // 示例检查
      if (!skill.examples?.length) {
        issues.push({ skillId: skill.id, message: '缺少示例（.eg()）', severity: 'info' })
      }

      // 触发词检查
      if (!skill.triggers.length) {
        issues.push({ skillId: skill.id, message: '缺少触发词（.on()），调度器无法自动匹配', severity: 'error' })
      }

      // 任务类型检查
      if (!skill.applicableTasks.length) {
        issues.push({ skillId: skill.id, message: '缺少适用任务类型（.forTask()）', severity: 'warning' })
      }

      // 依赖一致性检查
      for (const dep of skill.dependencies) {
        if (!idSet.has(dep)) {
          issues.push({ skillId: skill.id, message: `依赖「${dep}」在注册表中不存在`, severity: 'error' })
        }
      }

      // 外部规则文件检查
      if (skill.ruleReference) {
        const rulePath = resolve(defsDir, skill.ruleReference)
        if (!existsSync(rulePath)) {
          issues.push({ skillId: skill.id, message: `规则文件不存在: ${skill.ruleReference}`, severity: 'error' })
        }
      }

      // PD 检查：定义文件行数
      const defFilePath = getDefFilePath(skill)
      const defLines = safeReadLineCount(defFilePath)
      if (defLines > pdMaxLines) {
        issues.push({ skillId: skill.id, message: `定义文件行数 ${defLines} > ${pdMaxLines} (PD 约束)`, severity: 'warning' })
      }
    }

    return issues
  }

  // ==================== printReport ====================

  const pad = (s: string, len: number) => s.padEnd(len, ' ')

  const printReport = (issues: HealthIssue[], statusBySkill: SkillHealthStatus[]): void => {
    const errors = issues.filter(i => i.severity === 'error')
    const warnings = issues.filter(i => i.severity === 'warning')
    const infos = issues.filter(i => i.severity === 'info')

    console.log('\n🔍 技能健康检查报告（框架版）')
    console.log('='.repeat(50))
    console.log(`总技能数: ${allSkills.length}`)
    console.log(`错误: ${errors.length} | 警告: ${warnings.length} | 信息: ${infos.length}`)
    console.log('')

    // 问题列表
    for (const [label, items] of [
      ['❌ 错误 (必须修复):', errors],
      ['⚠️  警告 (建议修复):', warnings],
      ['ℹ️  信息:', infos],
    ] as const) {
      if (items.length > 0) {
        console.log(label)
        for (const e of items) {
          console.log(`  [${e.skillId}] ${e.message}`)
        }
        console.log('')
      }
    }

    // 状态矩阵
    console.log('📋 各技能详细状态:')
    console.log('─'.repeat(50))

    const maxIdLen = Math.max(...statusBySkill.map(s => s.id.length), 25)
    const header = `${pad('技能 ID', maxIdLen)} │ 生命周期 │ 版本号  │ ver │ anti│ eg  │ 依赖 │ 规则文件 │ PD  │ MDPD│ IO  │ GLOB│ TAG │ 弃用`
    const divider = `${'─'.repeat(maxIdLen)}─┼──────────┼─────────┼─────┼─────┼─────┼──────┼────────┼─────┼─────┼─────┼─────┼─────┼──────`

    console.log(header)
    console.log(divider)

    for (const s of statusBySkill) {
      const lc = lifecycleLabels[s.lifecycle]
      const ver = s.ver ? '✅  ' : '⚠️  '
      const verNum = pad(s.verNum, 7)
      const anti = s.anti ? '✅  ' : '❌  '
      const eg = s.eg ? '✅  ' : '❌  '
      const deps = s.depsOk ? '✅  ' : '⚠️  '
      const file = s.ruleFileOk ? '✅  ' : '❌  '
      const pd = s.pdOk ? '✅  ' : '⚠️  '
      const mdPd = s.mdPdOk ? '✅  ' : '⚠️  '
      const io = s.ioOk ? '✅  ' : '--  '
      const globs = s.globsOk ? '✅  ' : '--  '
      const tags = s.tagsOk ? '✅  ' : '--  '
      const depr = s.deprecated ? '⚠️  ' : '--  '
      console.log(`${pad(s.id, maxIdLen)} │ ${lc} │ ${verNum} │ ${ver}│ ${anti}│ ${eg} │ ${deps} │ ${file} │ ${pd}│ ${mdPd}│ ${io}│ ${globs}│ ${tags}│ ${depr}`)
    }
    console.log('')
  }

  // ==================== 返回 API ====================

  return {
    buildStatusRows,
    collectIssues,
    printReport,
  }
}
