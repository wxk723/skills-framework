/**
 * 技能指南生成器（框架通用版）
 *
 * 从注册表生成 Markdown 格式的技能调用指南。
 * 遵循 Matt Pocock 单一职责原则：此模块只负责生成 Markdown 文本，不涉及文件 I/O。
 *
 * 与项目版 guide.ts 的区别：
 * - 不再直接导入 SKILL_REGISTRY、CORE_SKILL_PRIO_THRESHOLD、TASK_LABELS
 * - 通过参数注入 registry API、阈值、标签映射
 * - generateSkillGuide() 接收所有外部依赖
 */

import type { RegistryAPI } from '../registry-base'
import type { SkillDefinition } from '../types'
import { isActiveSkill, SkillInvocation, SkillLifecycle } from '../types'

// ── 指南头部 ──

const GUIDE_HEADER = [
  '## 技能调用指南',
  '',
  '> 以下内容由技能框架自动生成，禁止手动编辑。',
  '> 修改技能请编辑对应 definitions/ 目录下的定义文件后重新同步。',
  '',
]

// ── 段落构建子函数 ──

/**
 * 构建「必用技能」段落
 *
 * 与 dispatchSkills 的"自动注入 MODEL"逻辑互补：
 * - generateSkillGuide 显示的是"用户应感知的必用技能"（不含 MODEL）
 * - dispatchSkills 运行时自动注入 MODEL 技能（无形约束）
 */
const buildCoreSkillsSection = (
  registry: SkillDefinition[],
  coreSkillPrioThreshold: number,
): string[] => {
  const lines: string[] = ['### 必用技能（所有相关任务自动加载）', '']

  const coreSkills = registry.filter(s =>
    s.priority >= coreSkillPrioThreshold
    && s.invocation !== SkillInvocation.MODEL
    && isActiveSkill(s),
  )
  for (const skill of coreSkills) {
    lines.push(`- **${skill.name}** (\`${skill.id}\`)：${skill.description}`)
  }

  return lines
}

/** 构建「MODEL 技能」段落 */
const buildModelSkillsSection = (registry: SkillDefinition[]): string[] => {
  const modelSkills = registry.filter(s =>
    s.invocation === SkillInvocation.MODEL && isActiveSkill(s),
  )
  if (modelSkills.length === 0) return []

  const lines: string[] = ['', '### MODEL 技能（AI 自动匹配，用户无需感知）', '']
  lines.push('> 以下技能由 AI 模型根据任务上下文自动注入，对所有任务生效。用户无需手动调用，也无需感知其存在。', '')
  for (const skill of modelSkills) {
    lines.push(`- **${skill.name}** (\`${skill.id}\`)：${skill.description}`)
  }

  return lines
}

/** 构建「已弃用技能」段落（lifecycle 为唯一权威来源） */
const buildDeprecatedSkillsSection = (registry: SkillDefinition[]): string[] => {
  const deprecatedSkills = registry.filter(s => s.lifecycle === SkillLifecycle.DEPRECATED)
  if (deprecatedSkills.length === 0) return []

  const lines: string[] = ['', '### ⚠️ 已弃用技能', '']
  for (const skill of deprecatedSkills) {
    const d = skill.deprecated
    if (d) {
      const replaced = d.replacedBy ? ` → 请迁移至 \`${d.replacedBy}\`` : ''
      const mig = d.migration ? `（迁移指南：${d.migration}）` : ''
      lines.push(`- ~~**${skill.name}** (\`${skill.id}\`)~~ 自 ${d.since} 起弃用${replaced}${mig}`)
    }
    else {
      lines.push(`- ~~**${skill.name}** (\`${skill.id}\`)~~ 已弃用（lifecycle: DEPRECATED）`)
    }
  }

  return lines
}

/** 构建「任务-技能映射表」段落 */
const buildTaskSkillMapSection = (
  registry: SkillDefinition[],
  coreSkillPrioThreshold: number,
  taskLabels: Record<string, string>,
  registryAPI: RegistryAPI,
): string[] => {
  const lines: string[] = ['', '### 任务-技能映射表', '', '| 任务类型 | 必用技能 | 建议技能 |', '|---------|---------|---------|']

  const allTasks = Array.from(new Set(registry.flatMap(s => s.applicableTasks)))
  for (const task of allTasks) {
    const taskSkills = registryAPI.querySkills({ task }).filter(s =>
      s.invocation !== SkillInvocation.MODEL
      && isActiveSkill(s)
      && !s.deprecated,
    )
    const hi = taskSkills.filter(s => s.priority >= coreSkillPrioThreshold).map(s => s.name).join('、') || '-'
    const lo = taskSkills.filter(s => s.priority < coreSkillPrioThreshold).map(s => s.name).join('、') || '-'
    const label = taskLabels[task] || task
    lines.push(`| ${label} | ${hi} | ${lo} |`)
  }

  return lines
}

/** 构建「技能详细规则索引」段落（指向 skills/*.md 原子文件） */
const buildDetailedRulesSection = (registry: SkillDefinition[]): string[] => {
  const skillsWithRules = registry.filter(s =>
    s.sections || s.ruleReference || s.antiPatterns?.length || s.examples?.length,
  )
  if (skillsWithRules.length === 0) return []

  const lines: string[] = ['', '### 技能详细规则', '']
  lines.push('> 规则详情存放于独立 `skills/*.md` 原子文件中。AI 应根据任务上下文按需读取对应文件，')
  lines.push('> 而非一次性加载全部规则。这遵循 Matt Pocock Skills 的原子化、文件化原则。')
  lines.push('', '| 技能名称 | ID | 规则文件 | 反模式 | 示例 |', '|---------|-----|---------|--------|------|')

  for (const skill of skillsWithRules) {
    const mdPath = `skills/${skill.category}/${skill.id}/SKILL.md`
    const antiCount = skill.antiPatterns?.length ?? 0
    const exampleCount = skill.examples?.length ?? 0
    const anti = antiCount > 0 ? String(antiCount) : '-'
    const eg = exampleCount > 0 ? `${exampleCount} 个` : '-'
    lines.push(`| ${skill.name} | \`${skill.id}\` | [${mdPath}](${mdPath}) | ${anti} | ${eg} |`)
  }

  lines.push('')
  return lines
}

/**
 * 生成技能调用的 Markdown 指南文本
 *
 * @param registryAPI            注册表 API
 * @param coreSkillPrioThreshold 核心技能优先级阈值
 * @param taskLabels             任务类型标签映射
 * @returns Markdown 格式的技能指南
 */
export const generateSkillGuide = (
  registryAPI: RegistryAPI,
  coreSkillPrioThreshold: number,
  taskLabels: Record<string, string>,
): string => {
  const registry = registryAPI.getRegistry()

  const lines: string[] = [
    ...GUIDE_HEADER,
    ...buildCoreSkillsSection(registry, coreSkillPrioThreshold),
    ...buildModelSkillsSection(registry),
    ...buildDeprecatedSkillsSection(registry),
    ...buildTaskSkillMapSection(registry, coreSkillPrioThreshold, taskLabels, registryAPI),
    ...buildDetailedRulesSection(registry),
  ]

  return lines.join('\n')
}
