/**
 * 技能管理中心 — 规则同步引擎（框架通用版）
 *
 * 负责将技能注册表的内容同步到项目级规则文件。
 *
 * 同步流程：
 * 1. 生成并写入 AGENTS.md（技能指南）
 * 2. 解析 CONTEXT.md 并生成 context-hint.ts（领域上下文）
 * 3. 生成 skills 目录下各 SKILL.md（跨 Agent 可移植格式）
 * 4. 生成 skills/README.md（外部 Agent 发现索引入口）
 * 5. 校验 AGENTS.md 完整性（章节数、截断检测）
 * 6. 校验 SKILL.md Matt Pocock 模板合规性
 *
 * 与项目版 sync.ts 的区别：
 * - 使用 createSyncEngine() 工厂模式，注入 registry API + config
 * - 不直接导入 SKILL_REGISTRY / CATEGORY_LABELS / PD_MAX_LINES
 * - 所有路径从 FrameworkConfig 计算
 */

import type { FrameworkConfig } from './config'
import type { RegistryAPI } from './registry-base'
import type { SkillDefinition } from './types'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isActiveSkill, SkillLifecycle } from './types'
import { generateSkillGuide } from './generators/guide'
import { generateSkillMd } from './generators/skill-md-generator'
import { validateAllSkillMds } from './generators/skill-md-validator'
import { hasUnclosedCodeBlocks } from './generators/utils'

// ==================== API 接口 ====================

export interface SyncEngineAPI {
  /** 执行全量同步 */
  syncAll: () => void
  /** 仅同步 AGENTS.md */
  syncAgentsMd: () => void
  /** 仅同步 SKILL.md 文件 */
  syncSkillMds: () => void
  /** 校验生成的文件完整性 */
  verify: () => void
}

// ==================== 同步标记 ====================

const SYNC_BEGIN_MARKER = '<!-- SKILLS_SYNC_BEGIN -->'
const SYNC_END_MARKER = '<!-- SKILLS_SYNC_END -->'

// ==================== 工厂函数 ====================

export function createSyncEngine(
  registry: RegistryAPI,
  config: FrameworkConfig,
): SyncEngineAPI {
  const { projectRoot, pdMaxLines, coreSkillPrioThreshold, taskLabels, categoryLabels, output } = config

  // 计算关键路径
  const agentsMdPath = resolve(projectRoot, output.agentsMdPath)
  const skillsOutputDir = resolve(projectRoot, output.skillsOutputDir)
  const defsDir = output.defsDir ? resolve(projectRoot, output.defsDir) : undefined
  const contextMdPath = output.contextMdPath ? resolve(projectRoot, output.contextMdPath) : undefined

  // ==================== 同步标记辅助 ====================

  const escapeRegex = (str: string): string => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  const wrapSkillSection = (taskLabelsMap: Record<string, string>): string => {
    const guide = generateSkillGuide(registry, coreSkillPrioThreshold, taskLabelsMap)
    return ['', SYNC_BEGIN_MARKER, guide, SYNC_END_MARKER, ''].join('\n')
  }

  // ==================== AGENTS.md 同步 ====================

  const syncAgentsMd = (): void => {
    if (!existsSync(agentsMdPath)) {
      console.warn(`[skills:sync] 文件不存在，跳过: ${agentsMdPath}`)
      return
    }

    const content = readFileSync(agentsMdPath, 'utf-8')
    const hasMarker = content.includes(SYNC_BEGIN_MARKER) && content.includes(SYNC_END_MARKER)

    let newContent: string
    if (hasMarker) {
      const regex = new RegExp(
        `${escapeRegex(SYNC_BEGIN_MARKER)}[\\s\\S]*?${escapeRegex(SYNC_END_MARKER)}`,
        'g',
      )
      newContent = content.replace(regex, wrapSkillSection(taskLabels).trim())
    }
    else {
      newContent = `${content.trimEnd()}\n${wrapSkillSection(taskLabels)}`
    }

    writeFileSync(agentsMdPath, newContent, 'utf-8')
    console.log(`[skills:sync] ✅ 已同步 AGENTS.md: ${agentsMdPath}`)
  }

  // ==================== CONTEXT.md 解析 ====================

  const extractTableEntities = (section: string): string[] => {
    const entities: string[] = []
    const lines = section.split('\n')
    for (const line of lines) {
      const match = line.match(/\|\s*\*\*(.+?)\*\*\s*\|/)
      if (match) {
        const name = match[1].trim()
        if (name !== '术语') entities.push(name)
      }
    }
    return entities
  }

  const extractPrefixes = (section: string): string[] => {
    const prefixes: string[] = []
    const lines = section.split('\n')
    for (const line of lines) {
      const match = line.match(/\|\s*\*\*(I\*|Dto\*|Vo\*|Api\s+后缀)\*\*\s*\|/)
      if (match) prefixes.push(match[1].trim())
    }
    return prefixes
  }

  const generateContextHint = (): string => {
    if (!contextMdPath || !existsSync(contextMdPath)) {
      return '使用默认上下文提示（未配置 CONTEXT.md）'
    }

    const content = readFileSync(contextMdPath, 'utf-8')

    const domainMatch = content.match(/\*\*业务领域\*\*\s*\|\s*(.+)/)
    const domain = domainMatch?.[1]?.trim() ?? '未指定'

    const entitySection = content.match(/### 2\.1 核心实体[\s\S]*?(?=### 2\.2|\n## 3\.)/)
    const entities = entitySection ? extractTableEntities(entitySection[0]) : []

    const flowMatch = content.match(/```\n([\s\S]+?)```/)
    const flow = flowMatch?.[1]?.trim() ?? '未指定'

    const techMatch = content.match(/(uni-?app|Vue3|Pinia|UnoCSS|TypeScript)/gi)
    const techStack = techMatch
      ? Array.from(new Set(techMatch.map(t => t === 'uniapp' ? 'uni-app' : t))).join(' + ')
      : '未指定'

    const lines = [
      `📍 业务领域：${domain}`,
      `📖 核心流程：${flow}`,
      `📦 技术栈：${techStack}`,
    ]

    if (entities.length > 0) {
      lines.push(`📋 核心实体：${entities.join('、')}`)
    }

    lines.push('📖 详细术语请参考 CONTEXT.md（项目根目录）')

    return lines.join('\n')
  }

  // ==================== SKILL.md 生成 ====================

  const syncSkillMds = (): void => {
    const allSkills = registry.getRegistry()
    const activeSkills = allSkills.filter(isActiveSkill)

    if (!existsSync(skillsOutputDir)) {
      mkdirSync(skillsOutputDir, { recursive: true })
    }

    let generated = 0
    for (const skill of activeSkills) {
      const skillDir = resolve(skillsOutputDir, skill.category, skill.id)
      if (!existsSync(skillDir)) {
        mkdirSync(skillDir, { recursive: true })
      }
      const filePath = resolve(skillDir, 'SKILL.md')
      const mdContent = generateSkillMd(skill, skillDir, { defsDir })
      writeFileSync(filePath, mdContent, 'utf-8')
      generated++
    }

    // 迁移清理：删除旧格式的平铺 .md 文件
    let migrated = 0
    if (existsSync(skillsOutputDir)) {
      const categoryDirs = readdirSync(skillsOutputDir, { withFileTypes: true })
        .filter(d => d.isDirectory())
      for (const catDir of categoryDirs) {
        const catPath = resolve(skillsOutputDir, catDir.name)
        try {
          const oldMdFiles = readdirSync(catPath, { withFileTypes: true })
            .filter(f => f.isFile() && f.name.endsWith('.md') && f.name !== 'README.md')
          for (const oldFile of oldMdFiles) {
            const skillId = oldFile.name.replace(/\.md$/, '')
            if (existsSync(resolve(catPath, skillId, 'SKILL.md'))) {
              unlinkSync(resolve(catPath, oldFile.name))
              migrated++
              console.log(`[skills:sync] 🧹 清理旧格式文件: skills/${catDir.name}/${oldFile.name}`)
            }
          }
        }
        catch { /* 读取失败则跳过该目录 */ }
      }
    }

    // 清理孤儿技能子目录
    const activeIds = new Set(activeSkills.map(s => s.id))
    let cleaned = 0
    if (existsSync(skillsOutputDir)) {
      try {
        const categoryDirs = readdirSync(skillsOutputDir, { withFileTypes: true })
          .filter(d => d.isDirectory())
        for (const catDir of categoryDirs) {
          const catPath = resolve(skillsOutputDir, catDir.name)
          try {
            const skillDirs = readdirSync(catPath, { withFileTypes: true })
              .filter(d => d.isDirectory())
            for (const skillDir of skillDirs) {
              if (!activeIds.has(skillDir.name)) {
                const orphanPath = resolve(catPath, skillDir.name)
                rmSync(orphanPath, { recursive: true, force: true })
                cleaned++
                console.log(`[skills:sync] 🧹 清理孤儿技能目录: skills/${catDir.name}/${skillDir.name}/`)
              }
            }
            // 清理空分类目录
            const remaining = readdirSync(catPath)
            if (remaining.length === 0) {
              rmSync(catPath, { recursive: true, force: true })
            }
          }
          catch { /* 读取失败则跳过 */ }
        }
      }
      catch { /* 读取失败则跳过 */ }
    }

    const migrationMsg = migrated > 0 ? `，迁移清理 ${migrated} 个旧格式文件` : ''
    const cleanupMsg = cleaned > 0 ? `，清理 ${cleaned} 个孤儿技能目录` : ''
    console.log(`[skills:sync] ✅ 已生成 ${generated} 个 SKILL.md 文件到 skills/ 目录${migrationMsg}${cleanupMsg}`)
  }

  // ==================== skills/README.md 索引入口 ====================

  const syncSkillsReadme = (): void => {
    const allSkills = registry.getRegistry()
    const activeSkills = allSkills.filter(isActiveSkill)

    // 按分类分组
    const byCategory = new Map<string, SkillDefinition[]>()
    for (const s of activeSkills) {
      const cat = byCategory.get(s.category) ?? []
      cat.push(s)
      byCategory.set(s.category, cat)
    }

    const lines: string[] = [
      `# Skills — ${activeSkills.length} 个可用技能`,
      '',
      '> 此目录为 Matt Pocock / Anthropic Agent Skills 标准的 **跨 Agent 可移植技能库**。',
      '> 每个技能拥有独立子目录 `{category}/{id}/SKILL.md`（固定文件名），',
      '> 遵循 YAML frontmatter（`name`、`description`、`version` 等元数据）+ Markdown 正文格式，',
      '> 可被任何 AI Agent（Claude Code、Cursor、Codex 等）识别和加载。',
      '',
      '## 格式说明',
      '',
      '- 目录结构：`skills/{category}/{skill-id}/SKILL.md`（Anthropic Agent Skills 标准）',
      '- YAML frontmatter 包含 `name`、`description`、`version`、`category`、`tags` 等元数据',
      '- 正文包含 **Description**、**Anti-patterns**、**Examples**、**Rules** 章节',
      '- 大型规则的详细内容通过 `## Reference` 链接外置到 definitions/ 目录',
      '- 遵循 **Progressive Disclosure** 原则：技能文件保持精简（≤200 行），详细规则按需加载',
      '',
      '## 按分类索引',
      '',
    ]

    const sortedCategories = Array.from(byCategory.keys()).sort()
    for (const cat of sortedCategories) {
      const skills = byCategory.get(cat) ?? []
      const label = categoryLabels[cat] ?? cat
      lines.push(`### ${label}（${skills.length} 个）`)
      lines.push('')
      lines.push('| 技能名称 | ID | 版本 | 描述 | 规则文件 |')
      lines.push('|---------|-----|------|------|---------|')
      for (const s of skills) {
        const ver = s.version ?? '-'
        const desc = s.description.length > 40 ? `${s.description.slice(0, 40)}...` : s.description
        const mdPath = `${cat}/${s.id}/SKILL.md`
        lines.push(`| ${s.name} | \`${s.id}\` | ${ver} | ${desc} | [${mdPath}](${mdPath}) |`)
      }
      lines.push('')
    }

    // 废弃技能提示
    const deprecatedSkills = allSkills.filter(s => s.lifecycle === SkillLifecycle.DEPRECATED)
    if (deprecatedSkills.length > 0) {
      lines.push('## ⚠️ 已弃用技能')
      lines.push('')
      for (const s of deprecatedSkills) {
        const d = s.deprecated
        const migrated = d?.replacedBy ? ` → ${d.replacedBy}` : ''
        lines.push(`- ~~${s.name}~~ (\`${s.id}\`)${migrated}`)
      }
      lines.push('')
    }

    // 外部 Agent 使用说明
    lines.push(
      '## 外部 Agent 加载方式',
      '',
      '### Claude Code / Codex',
      '',
      '```',
      '# 扫描 skills/ 目录下所有 SKILL.md 文件，读取 YAML frontmatter 获取元数据',
      '# 根据 description / globs / when 字段自动匹配当前任务所需的技能',
      '# 加载匹配技能的完整内容（含 Anti-patterns 和 Examples）',
      '# 若技能有 Reference 链接，按需跟随链接加载详细规则',
      '```',
      '',
      '### Cursor / 其他 Agent',
      '',
      '```',
      '# 通过文件系统读取 skills/*.md 的 YAML frontmatter 构建可用技能列表',
      '# 将技能名称以 @skill-name 格式展示给用户，用户可主动触发',
      '# Agent 根据文件内容（Anti-patterns / Examples）约束代码生成行为',
      '```',
      '',
      '> **提示**：详细规则定义文件位于项目 definitions/ 目录。',
      '> 同步命令：`pnpm skills:sync`（从 TS 定义重新生成全部 skills/*.md）。',
      '',
    )

    const readmePath = resolve(skillsOutputDir, 'README.md')
    writeFileSync(readmePath, lines.join('\n'), 'utf-8')
    console.log('[skills:sync] ✅ 已生成 skills/README.md 索引入口')
  }

  // ==================== 完整性校验 ====================

  const verify = (): void => {
    // 1. AGENTS.md 校验
    if (!existsSync(agentsMdPath)) {
      console.warn(`[skills:verify] ⚠️ AGENTS.md 不存在: ${agentsMdPath}`)
    }
    else {
      const content = readFileSync(agentsMdPath, 'utf-8')

      if (!content.includes(SYNC_BEGIN_MARKER) || !content.includes(SYNC_END_MARKER)) {
        console.warn('[skills:verify] ⚠️ AGENTS.md 缺少同步标记！文案可能未正确注入')
      }
      else {
        // 统计「技能详细规则」索引表行数
        const detailRows = content.match(/^\| .+? \| `.+?` \| \[skills\/.+?\]\(skills\/.+?\) \| .+? \| .+? \|$/gm)
        const rowsCount = detailRows?.length ?? 0
        const allSkills = registry.getRegistry()
        const expectedCount = allSkills.filter(s =>
          s.sections || s.ruleReference || s.antiPatterns?.length || s.examples?.length,
        ).length

        if (rowsCount !== expectedCount) {
          console.warn(
            `[skills:verify] ⚠️ 详细规则索引行数(${rowsCount})与期望(${expectedCount})不一致`,
          )
        }
        else {
          console.log(`[skills:verify] ✅ 详细规则索引行数校验通过 (${rowsCount}/${expectedCount})`)
        }

        if (hasUnclosedCodeBlocks(content.trimEnd())) {
          console.warn('[skills:verify] ⚠️ AGENTS.md 检测到未闭合的 Markdown 代码块，可能被截断')
        }
      }
    }

    // 2. SKILL.md 模板校验
    const allSkills = registry.getRegistry()
    const activeSkills = allSkills.filter(isActiveSkill)
    const validationResults = validateAllSkillMds(activeSkills, skillsOutputDir, pdMaxLines)

    let validationErrors = 0
    let validationWarnings = 0
    validationResults.forEach((result) => {
      if (!result.isValid) {
        for (const err of result.errors) {
          console.warn(`[skills:verify] ⚠️ [${result.skillId}] ${err}`)
          validationErrors++
        }
      }
      for (const warn of result.warnings) {
        console.warn(`[skills:verify] 💡 [${result.skillId}] ${warn}`)
        validationWarnings++
      }
    })

    if (validationErrors > 0 || validationWarnings > 0) {
      console.log(
        `[skills:verify] 📋 模板校验完成：${validationErrors} 个错误，${validationWarnings} 个建议（共 ${activeSkills.length} 个技能）`,
      )
    }
    else {
      console.log(`[skills:verify] ✅ 模板校验通过：全部 ${activeSkills.length} 个 SKILL.md 符合 Matt Pocock 标准格式`)
    }
  }

  // ==================== 全量同步 ====================

  const syncAll = (): void => {
    console.log('[skills:sync] 开始全量同步...')

    // ① 技能指南 → AGENTS.md
    console.log('[skills:sync] 正在生成技能指南...')
    syncAgentsMd()

    // ② CONTEXT.md → context hint（打印供外部使用）
    const ctxHint = generateContextHint()
    if (ctxHint) {
      console.log(`[skills:sync] ✅ 已解析上下文提示:\n${ctxHint}`)
    }

    // ③ SKILL.md → skills/ 目录
    syncSkillMds()

    // ④ skills/README.md 索引入口
    syncSkillsReadme()

    // ⑤ 完整性校验
    verify()

    console.log('[skills:sync] 全量同步完成！')
  }

  return {
    syncAll,
    syncAgentsMd,
    syncSkillMds,
    verify,
  }
}
