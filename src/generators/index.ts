/**
 * 生成器模块 — 桶导出
 *
 * 包含：
 * - skill-md-generator：SKILL.md 格式生成
 * - skill-md-validator：SKILL.md 格式校验
 * - guide：技能调用指南生成（Markdown 格式）
 * - utils：共享工具函数
 */

export { generateSkillGuide } from './guide'
export { generateSkillMd } from './skill-md-generator'
export type { SkillMdGeneratorOptions } from './skill-md-generator'
export { validateSkillMd, validateAllSkillMds } from './skill-md-validator'
export type { SkillMdValidationResult } from './skill-md-validator'
export { findProjectRoot, hasUnclosedCodeBlocks } from './utils'
