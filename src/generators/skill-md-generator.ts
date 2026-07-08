/**
 * SKILL.md 生成器（Matt Pocock 跨 Agent 可移植格式）
 *
 * 将 SkillDefinition 转换为 Matt Pocock 标准 SKILL.md 格式。
 * 从 sync.ts 独立提取，遵循单一职责：只负责格式转换，不涉及文件 I/O。
 *
 * TS 定义 → SKILL.md 映射：
 * - skill.name → # heading
 * - skill.description → YAML description + 概述段落
 * - skill.antiPatterns → ## Anti-patterns
 * - skill.examples → ## Examples
 * - skill.sections / ruleReference → ## Rules
 *
 * 生成的 Markdown 遵循 Matt Pocock 的 SKILL.md 模板：
 * - YAML frontmatter 包含 description / version / category / tags 等元数据
 * - 主体包含 Description、Anti-patterns、Examples、Rules 章节
 * - Progressive Disclosure：大型规则通过 ## Reference 链接外置，保持文件 ≤200 行
 */

import type { SkillDefinition } from '../types'
import { resolve } from 'node:path'
import { SkillLifecycle } from '../types'

/**
 * 生成器配置
 */
export interface SkillMdGeneratorOptions {
  /** definitions/ 目录的绝对路径，用于计算 ruleReference 的相对链接 */
  defsDir?: string
}

// ── YAML Frontmatter 生成 ──

const buildFrontmatter = (skill: SkillDefinition): string[] => {
  const lines: string[] = ['---']
  lines.push(`name: "${skill.name.replace(/"/g, '\\"')}"`)
  lines.push(`description: "${skill.description.replace(/"/g, '\\"')}"`)
  if (skill.version)
    lines.push(`version: "${skill.version}"`)
  if (skill.category)
    lines.push(`category: "${skill.category}"`)
  if (skill.invocation && skill.invocation !== 'both')
    lines.push(`invocation: "${skill.invocation}"`)
  if (skill.when) {
    const w = skill.when
    if (Array.isArray(w)) {
      lines.push(`when: [${w.map(v => `"${v}"`).join(', ')}]`)
    }
    else {
      lines.push(`when: "${w}"`)
    }
  }
  if (skill.globs?.length)
    lines.push(`globs: [${skill.globs.map(g => `"${g}"`).join(', ')}]`)
  if (skill.tags?.length)
    lines.push(`tags: [${skill.tags.map(t => `"${t}"`).join(', ')}]`)
  if (skill.parentSkills?.length)
    lines.push(`parentSkills: [${skill.parentSkills.map(p => `"${p}"`).join(', ')}]`)
  if (skill.changelog?.length) {
    const changelogParts = skill.changelog.map(c =>
      `{ version: "${c.version}", date: "${c.date}", change: "${c.change.replace(/"/g, '\\"')}" }`,
    )
    lines.push(`changelog: [${changelogParts.join(', ')}]`)
  }
  if (skill.lifecycle && skill.lifecycle !== 'active')
    lines.push(`lifecycle: "${skill.lifecycle}"`)
  if (skill.loadHint)
    lines.push(`loadHint: "${skill.loadHint}"`)
  if (skill.externalPath)
    lines.push(`externalPath: "${skill.externalPath}"`)
  if (skill.inputs?.length) {
    const ioParts = skill.inputs.map(io =>
      `{ name: "${io.name}", description: "${io.description.replace(/"/g, '\\"')}"${io.required ? ', required: true' : ''} }`,
    )
    lines.push(`inputs: [${ioParts.join(', ')}]`)
  }
  if (skill.outputs?.length) {
    const ioParts = skill.outputs.map(io =>
      `{ name: "${io.name}", description: "${io.description.replace(/"/g, '\\"')}" }`,
    )
    lines.push(`outputs: [${ioParts.join(', ')}]`)
  }
  lines.push('---', '')
  return lines
}

// ── 正文生成 ──

const buildBody = (skill: SkillDefinition, outputDir: string, defsDir?: string): string[] => {
  const lines: string[] = []

  // Title + Description
  lines.push(`# ${skill.name}`, '', '## Description', '', skill.description, '')

  // Anti-patterns
  if (skill.antiPatterns?.length) {
    lines.push('## Anti-patterns', '')
    for (const anti of skill.antiPatterns) lines.push(`- ❌ ${anti}`)
    lines.push('')
  }

  // Examples
  if (skill.examples?.length) {
    lines.push('## Examples', '')
    for (const eg of skill.examples) {
      lines.push('### Input', '', eg.input, '', '### Expected Output', '', eg.output, '')
    }
  }

  // Rules (内联 sections)
  if (skill.sections?.length) {
    const hasAntiOrEg = (skill.antiPatterns?.length || 0) + (skill.examples?.length || 0) > 0
    if (hasAntiOrEg) {
      lines.push('## Rules', '')
    }
    for (const section of skill.sections) {
      lines.push(`### ${section.title}`, '', section.content, '')
    }
  }

  // External rule reference（PD 约束：仅链接不嵌入）
  if (skill.ruleReference && defsDir) {
    const targetFile = resolve(defsDir, skill.ruleReference)
    // 使用相对路径从 outputDir 计算到 defsDir 的相对链接
    const refLink = targetFile.replace(/\\/g, '/')
    lines.push(
      '## Reference',
      '',
      `> 📄 详细规则外置文件: [${skill.ruleReference}](${refLink})`,
      '> 遵循 Matt Pocock Progressive Disclosure 原则，保持技能文件精简（≤200 行）。',
      `> 项目内路径: \`${skill.ruleReference}\`（AI Agent 可使用 read_file 工具按需读取完整规则）`,
      '',
    )
  }

  // Changelog
  if (skill.changelog?.length) {
    lines.push('## Changelog', '')
    for (const entry of skill.changelog) {
      lines.push(`- **v${entry.version}** (${entry.date})：${entry.change}`)
    }
    lines.push('')
  }

  // Deprecation notice
  if (skill.lifecycle === SkillLifecycle.DEPRECATED || skill.deprecated) {
    lines.push('## ⚠️ Deprecated', '')
    if (skill.deprecated) {
      lines.push(`This skill has been deprecated since v${skill.deprecated.since}.`)
      if (skill.deprecated.replacedBy)
        lines.push(`Please migrate to \`${skill.deprecated.replacedBy}\`.`)
      if (skill.deprecated.migration)
        lines.push(`Migration guide: ${skill.deprecated.migration}`)
    }
    else {
      lines.push(`This skill has been deprecated (lifecycle: ${skill.lifecycle}).`)
    }
    lines.push('')
  }

  return lines
}

/**
 * 将技能定义转换为 Matt Pocock 标准 SKILL.md 格式
 *
 * @param skill      技能定义
 * @param outputDir  输出目录（用于计算 ruleReference 相对链接）
 * @param options    可选配置（defsDir 等）
 * @returns 完整的 SKILL.md 内容字符串
 */
export const generateSkillMd = (
  skill: SkillDefinition,
  outputDir: string,
  options?: SkillMdGeneratorOptions,
): string => {
  return [
    ...buildFrontmatter(skill),
    ...buildBody(skill, outputDir, options?.defsDir),
  ].join('\n')
}
