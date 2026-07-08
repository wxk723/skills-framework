/**
 * 工作流提示 — 门控 + 推荐流水线 + when/globs + 继承链
 *
 * 将 dispatcher.ts 中的提示生成函数提取到独立模块，
 * 遵循 Matt Pocock 单一职责原则。
 *
 * 与项目版 workflow.ts 的关键区别：
 * - buildGateInfo 接收 pipelineGateConfig 参数（不再 import PIPELINE_GATE_CONFIG）
 * - buildWorkflowHint 接收 workflowMap 参数（不再 import TASK_WORKFLOW_MAP）
 * - buildInheritanceHint 接收 registeredSkills 参数（不再 import SKILL_REGISTRY）
 * - PHASE_LABELS 从参数传入（不再 import constants）
 */

import type { MissingDependency, PipelineGateInfo, SkillDefinition, TaskTrigger } from './types'
import { SkillPhase } from './types'

/** 默认阶段标签（项目可通过 config.phaseLabels 覆盖） */
const DEFAULT_PHASE_LABELS: Record<string, string> = {
  [SkillPhase.PRE_TASK]: '前置阶段',
  [SkillPhase.DURING_TASK]: '执行阶段',
  [SkillPhase.POST_TASK]: '后置阶段',
}

/** 带 emoji 的阶段标签 */
const PHASE_LABELS_EMOJI: Record<SkillPhase, string> = {
  [SkillPhase.PRE_TASK]: '🧠 前置阶段（分析/计划）',
  [SkillPhase.DURING_TASK]: '🔨 执行阶段（编码/实现）',
  [SkillPhase.POST_TASK]: '✅ 后置阶段（验证/审查）',
} as const

/**
 * 构建管线门控信息
 */
export const buildGateInfo = (
  pipeline: SkillDefinition[][],
  pipelineGateConfig: Partial<Record<SkillPhase, boolean>> = {},
  standardPipeline: SkillPhase[] = [SkillPhase.PRE_TASK, SkillPhase.DURING_TASK, SkillPhase.POST_TASK],
  phaseLabels: Record<string, string> = DEFAULT_PHASE_LABELS,
): PipelineGateInfo => {
  const gates: string[] = []
  for (let i = 0; i < standardPipeline.length; i++) {
    const phase = standardPipeline[i]
    if (!pipelineGateConfig[phase]) continue
    if (!pipeline[i] || pipeline[i].length === 0) continue
    const prevIdx = i - 1
    const prevPhase = prevIdx >= 0 ? (phaseLabels[standardPipeline[prevIdx]] ?? standardPipeline[prevIdx]) : '初始'
    if (prevIdx >= 0 && (!pipeline[prevIdx] || pipeline[prevIdx].length === 0)) continue
    gates.push(
      `- **${phaseLabels[phase] ?? phase}**：🚪 门控 — 必须确认 ${prevPhase} 所有技能通过后方可执行`,
    )
  }

  const instruction = gates.length > 0
    ? ['## 🚪 管线门控规则', '', '本次任务启用了管线门控，必须按阶段顺序严格执行：', '', ...gates].join('\n')
    : ''

  return {
    enabled: gates.length > 0,
    stages: { ...pipelineGateConfig } as Record<SkillPhase, boolean>,
    instruction,
  }
}

/**
 * 根据任务类型生成推荐工作流提示
 */
export const buildWorkflowHint = (
  taskType: TaskTrigger | undefined,
  workflowMap: Partial<Record<string, import('./types').WorkflowTemplate>> = {},
): string => {
  if (!taskType || !workflowMap[taskType]) return ''

  const workflow = workflowMap[taskType]!

  const lines: string[] = [
    '',
    '## 📋 推荐工作流（Matt Pocock 线性流水线）',
    '',
    `> **${workflow.name}**：${workflow.description}`,
    '> 以下为推荐执行顺序，必用步骤（⭐）不可跳过。',
    '',
  ]

  const phases = [SkillPhase.PRE_TASK, SkillPhase.DURING_TASK, SkillPhase.POST_TASK]
  for (const phase of phases) {
    const phaseSteps = workflow.steps.filter(s => s.phase === phase)
    if (phaseSteps.length === 0) continue
    lines.push(`### ${PHASE_LABELS_EMOJI[phase]}`)
    lines.push('')
    for (let i = 0; i < phaseSteps.length; i++) {
      const step = phaseSteps[i]
      const arrow = i < phaseSteps.length - 1 ? ' ⤵' : ''
      lines.push(`${i + 1}. ${step.required ? '⭐ ' : ''}\`${step.skillId}\` — ${step.description}${arrow}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * 构建 Matt Pocock 条件加载指令
 */
export const buildWhenGlobsHint = (skills: SkillDefinition[]): string | undefined => {
  const conditionalSkills = skills.filter(s => s.when || s.globs?.length)
  if (conditionalSkills.length === 0) return undefined

  const lines: string[] = [
    '## 🎯 Matt Pocock 条件加载指南（when/globs）',
    '',
    '> 以下技能设置了条件加载规则，并非无条件激活。',
    '> **AI 必须**：基于当前任务上下文（正在编辑的文件、用户意图）对照以下条件决定是否加载。',
    '',
    '| 技能 | 何时加载（when） | 文件匹配（globs） |',
    '|------|-----------------|-------------------|',
  ]

  for (const skill of conditionalSkills) {
    const whenValue = skill.when
    const whenCell = whenValue
      ? (Array.isArray(whenValue) ? whenValue.join('；') : whenValue)
      : '-'
    const globsCell = skill.globs?.length ? skill.globs.map(g => `\`${g}\``).join(', ') : '-'
    lines.push(`| **${skill.name}** (\`${skill.id}\`) | ${whenCell} | ${globsCell} |`)
  }

  lines.push(
    '',
    '### 决策规则',
    '',
    '1. **when 匹配**：当前任务是否满足 "何时加载" 列的条件？满足 → 加载',
    '2. **globs 匹配**：当前编辑的文件路径是否匹配 "文件匹配" 列中的任一 glob？匹配 → 加载',
    '3. **二选一即可**：when 匹配 或 globs 匹配 任一满足即可加载该技能',
    '4. **MODEL 技能**：即使条件不满足，若属于 MODEL 调用模式，也应默认加载（无形约束）',
  )

  return lines.join('\n')
}

/**
 * 检查技能管线的硬依赖是否满足
 */
export const checkHardDependencies = (
  skills: SkillDefinition[],
  registeredIds: Set<string>,
  registeredSkills: SkillDefinition[],
): MissingDependency[] => {
  if (skills.length === 0) return []

  const missing: MissingDependency[] = []
  const idsInPipeline = new Set(skills.map(s => s.id))

  for (const skill of skills) {
    for (const depId of skill.dependencies) {
      if (idsInPipeline.has(depId)) continue

      const depSkill = registeredSkills.find(s => s.id === depId)
      const isExternal = !!depSkill?.externalPath

      missing.push({
        skillId: skill.id,
        skillName: skill.name,
        depId,
        isExternal,
      })

      if (isExternal) {
        console.warn(
          `[skills] ⚠️ 外部代理技能依赖: "${skill.name}" 依赖 "${depId}"（外部代理 ~/.agents/skills/），请确认已安装`,
        )
      }
      else {
        console.warn(
          `[skills] ⚠️ 未知依赖: "${skill.name}" 依赖 "${depId}"，该技能未在注册表中找到`,
        )
      }
    }
  }

  return missing
}

/**
 * 构建继承链提示
 */
export const buildInheritanceHint = (skills: SkillDefinition[]): string | undefined => {
  const pipelineIds = new Set(skills.map(s => s.id))

  const missingParents = new Map<string, { childId: string, childName: string, parentIds: string[] }>()
  for (const skill of skills) {
    if (!skill.parentSkills?.length) continue
    const notInPipeline = skill.parentSkills.filter(p => !pipelineIds.has(p))
    if (notInPipeline.length > 0) {
      missingParents.set(skill.id, {
        childId: skill.id,
        childName: skill.name,
        parentIds: notInPipeline,
      })
    }
  }

  if (missingParents.size === 0) return undefined

  const lines: string[] = [
    '## 🧬 Matt Pocock 继承链提示',
    '',
    '> 以下技能通过 `compose()` / `variant()` 继承了父技能，但父技能不在当前管线中。',
    '> **AI 建议**：考虑是否也需要加载父技能以获取完整规则集。',
    '',
    '| 当前技能 | 未加载的父技能 |',
    '|---------|--------------|',
  ]

  const missingEntries = Array.from(missingParents.values())
  for (const info of missingEntries) {
    const parentsCell = info.parentIds.map(p => `\`${p}\``).join(', ')
    lines.push(`| **${info.childName}** (\`${info.childId}\`) | ${parentsCell} |`)
  }

  lines.push(
    '',
    '### 决策建议',
    '',
    '1. 如果子技能的规则引用或依赖父技能的概念，应一并加载父技能',
    '2. 如果子技能是对父技能的完全覆盖/替代，可跳过父技能',
    '3. 优先查阅父技能的 description 字段判断相关性',
  )

  return lines.join('\n')
}
