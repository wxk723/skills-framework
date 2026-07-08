/**
 * 技能匹配引擎 — globs 匹配 + when 条件评估
 *
 * Matt Pocock 核心思想：globs/when 不应只是提示文本，应由系统自动评估。
 *
 * 与项目版 matcher.ts 的关键区别：
 * - `require('minimatch')` 改为 ESM `await import('minimatch')` + CJS fallback
 * - `matchGlobs` 和 `evaluateConditionalSkill` 变为 async
 */

import type { SkillDefinition } from './types'
import { SkillInvocation } from './types'

// ==================== globs 匹配引擎 ====================

let minimatchModule: typeof import('minimatch') | null = null
let minimatchLoadAttempted = false

const getMinimatch = async (): Promise<typeof import('minimatch') | null> => {
  if (minimatchModule) return minimatchModule
  if (minimatchLoadAttempted) return null
  minimatchLoadAttempted = true
  try {
    minimatchModule = await import('minimatch')
    return minimatchModule
  }
  catch {
    // ESM 失败，尝试 CJS require（兼容旧环境）
    try {
      /* eslint-disable ts/no-require-imports */
      minimatchModule = require('minimatch') as typeof import('minimatch')
      /* eslint-enable ts/no-require-imports */
      return minimatchModule
    }
    catch { return null }
  }
}

/**
 * 检查文件路径是否匹配任一 glob 模式（async 版本）
 */
export const matchGlobs = async (filePaths: string[], globs: string[]): Promise<boolean> => {
  const mm = await getMinimatch()
  if (!mm) return false

  const { minimatch } = mm
  return filePaths.some(fp =>
    globs.some(pattern => minimatch(fp, pattern, { dot: true })),
  )
}

// ==================== when 条件结构化评估 ====================

/**
 * 结构化评估 when 条件
 */
export const evaluateWhenCondition = (when: string | string[], description: string): boolean => {
  const conditions = Array.isArray(when) ? when : [when]
  const lowerDesc = description.toLowerCase()

  return conditions.some((condition) => {
    const lowerCond = condition.toLowerCase()

    // 策略 1：整体子串匹配
    if (lowerDesc.includes(lowerCond))
      return true

    // 策略 2：提取有意义的词（中文字符序列 ≥2 + 英文单词 ≥3）
    const keywords = lowerCond.match(/[\u4E00-\u9FFF]{2,}|[a-z]{3,}/g) ?? []

    if (keywords.length === 0) {
      return false
    }

    if (keywords.length === 1) {
      return lowerDesc.includes(keywords[0])
    }

    // 多个关键词：至少 60% 匹配即可
    const matchCount = keywords.filter(kw => lowerDesc.includes(kw)).length
    return matchCount >= Math.ceil(keywords.length * 0.6)
  })
}

/**
 * 评估技能的 when 条件 + globs 匹配（async 版本）
 */
export const evaluateConditionalSkill = async (
  skill: SkillDefinition,
  description: string,
  filePaths: string[],
): Promise<boolean> => {
  // MODEL 技能无条件加载
  if (skill.invocation === SkillInvocation.MODEL)
    return true

  let matched = false

  // when 条件评估
  if (skill.when) {
    const whenValue = typeof skill.when === 'string' ? skill.when : skill.when
    if (evaluateWhenCondition(whenValue, description)) {
      matched = true
    }
  }

  // globs 文件路径匹配
  if (!matched && skill.globs?.length && filePaths.length > 0) {
    if (await matchGlobs(filePaths, skill.globs)) {
      matched = true
    }
  }

  return matched
}
