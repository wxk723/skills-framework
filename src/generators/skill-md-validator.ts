/**
 * SKILL.md 模板校验器（Matt Pocock 标准格式验证）
 *
 * 在校验时自动检查每个生成的 SKILL.md 文件
 * 是否符合 Matt Pocock 的标准 SKILL.md 模板规范。
 *
 * 检查项：
 * - YAML frontmatter 完整性（name / description 必须存在）
 * - 必需章节存在性（## Description）
 * - 推荐章节存在性（## Anti-patterns / ## Examples）
 * - 无未闭合的 Markdown 代码块（截断检测）
 * - 文件行数符合 Progressive Disclosure 约束
 *
 * 此模块从 sync.ts 的 verifyAgentsIntegrity 独立提取，
 * 专注于单个 SKILL.md 文件的格式合规性验证。
 */

import type { SkillDefinition } from '../types'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hasUnclosedCodeBlocks } from './utils'

/** 单文件校验结果 */
export interface SkillMdValidationResult {
  skillId: string
  skillName: string
  filePath: string
  /** 是否通过所有必需检查 */
  isValid: boolean
  /** 校验失败原因列表 */
  errors: string[]
  /** 警告（建议修复） */
  warnings: string[]
}

// ── 检查 1：YAML frontmatter 完整性 ──

const checkYamlFrontmatter = (content: string): string[] => {
  const errors: string[] = []

  if (!content.startsWith('---')) {
    errors.push('缺少 YAML frontmatter 开始标记 (---)')
    return errors
  }

  const endIdx = content.indexOf('---', 3)
  if (endIdx === -1) {
    errors.push('YAML frontmatter 缺少结束标记 (---)')
    return errors
  }

  const frontmatter = content.substring(3, endIdx)

  // Matt Pocock 强制字段：name 和 description
  if (!frontmatter.includes('name:')) {
    errors.push('YAML frontmatter 缺少 name 字段（Matt Pocock 强制要求）')
  }
  if (!frontmatter.includes('description:')) {
    errors.push('YAML frontmatter 缺少 description 字段（Matt Pocock 强制要求）')
  }

  return errors
}

// ── 检查 2：必需章节 ──

const checkRequiredSections = (content: string): string[] => {
  const errors: string[] = []
  if (!content.includes('## Description')) {
    errors.push('缺少 ## Description 章节（Matt Pocock 标准模板要求）')
  }
  return errors
}

// ── 检查 3：推荐章节（警告级别） ──

const checkRecommendedSections = (content: string): string[] => {
  const warnings: string[] = []
  if (!content.includes('## Anti-patterns') && !content.includes('## Anti-Patterns')) {
    warnings.push('缺少 ## Anti-patterns 章节（Matt Pocock 建议每个技能包含至少 1 条反模式）')
  }
  if (!content.includes('## Examples')) {
    warnings.push('缺少 ## Examples 章节（Matt Pocock 建议每个技能包含至少 1 个示例）')
  }
  return warnings
}

// ── 检查 4：未闭合代码块（截断信号，使用共享工具函数 DRY） ──

const checkUnclosedCodeBlocks = (content: string): string[] => {
  const errors: string[] = []
  if (hasUnclosedCodeBlocks(content)) {
    errors.push('检测到未闭合的 Markdown 代码块，文件可能被截断')
  }
  return errors
}

// ── 检查 5：Progressive Disclosure 行数约束 ──

const checkPdLineLimit = (content: string, pdMaxLines: number): string[] => {
  const warnings: string[] = []
  const lineCount = content.split('\n').length
  if (lineCount > pdMaxLines) {
    warnings.push(
      `文件包含 ${lineCount} 行（超过 ${pdMaxLines} 行 PD 约束）。`
      + `建议将大型规则外置到 ## Reference 链接中`,
    )
  }
  return warnings
}

// ── 检查 6：空文件 ──

const checkNonEmpty = (content: string): string[] => {
  return content.trim().length === 0 ? ['文件为空'] : []
}

// ── 公开 API ──

/**
 * 校验单个 SKILL.md 文件是否符合 Matt Pocock 标准模板
 *
 * @param skill   技能定义（用于错误消息中的标识）
 * @param filePath SKILL.md 文件的绝对路径
 * @param pdMaxLines PD 最大行数限制
 * @returns 校验结果（含 errors 和 warnings）
 */
export const validateSkillMd = (
  skill: SkillDefinition,
  filePath: string,
  pdMaxLines: number,
): SkillMdValidationResult => {
  const result: SkillMdValidationResult = {
    skillId: skill.id,
    skillName: skill.name,
    filePath,
    isValid: true,
    errors: [],
    warnings: [],
  }

  if (!existsSync(filePath)) {
    result.errors.push(`文件不存在: ${filePath}`)
    result.isValid = false
    return result
  }

  const content = readFileSync(filePath, 'utf-8')

  // 空文件检查
  const emptyErrors = checkNonEmpty(content)
  if (emptyErrors.length > 0) {
    result.errors.push(...emptyErrors)
    result.isValid = false
    return result
  }

  // YAML frontmatter
  const yamlErrors = checkYamlFrontmatter(content)
  result.errors.push(...yamlErrors)

  // 必需章节
  const sectionErrors = checkRequiredSections(content)
  result.errors.push(...sectionErrors)

  // 推荐章节（警告）
  result.warnings.push(...checkRecommendedSections(content))

  // 未闭合代码块
  const codeBlockErrors = checkUnclosedCodeBlocks(content)
  result.errors.push(...codeBlockErrors)

  // PD 行数约束（警告）
  result.warnings.push(...checkPdLineLimit(content, pdMaxLines))

  result.isValid = result.errors.length === 0
  return result
}

/**
 * 批量校验：对注册表中的所有 ACTIVE 技能执行 SKILL.md 格式校验
 *
 * @param activeSkills    活跃技能列表
 * @param skillsOutputDir  skills/ 输出目录的绝对路径
 * @param pdMaxLines       PD 最大行数限制
 * @returns 按技能 ID 索引的校验结果映射
 */
export const validateAllSkillMds = (
  activeSkills: SkillDefinition[],
  skillsOutputDir: string,
  pdMaxLines: number,
): Map<string, SkillMdValidationResult> => {
  const results = new Map<string, SkillMdValidationResult>()

  for (const skill of activeSkills) {
    const filePath = resolve(skillsOutputDir, skill.category, skill.id, 'SKILL.md')
    results.set(skill.id, validateSkillMd(skill, filePath, pdMaxLines))
  }

  return results
}
