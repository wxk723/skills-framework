/**
 * 候选技能映射 — 语义选择终筛
 *
 * Matt Pocock 核心原则：关键词匹配是初筛，语义理解是终筛。
 *
 * 与项目版 candidates.ts 的关键区别：
 * - CORE_SKILL_PRIO_THRESHOLD 从参数传入而非 import constants
 */

import type { SkillCandidateInfo, SkillDefinition } from './types'
import { isActiveSkill, SkillInvocation, SkillLifecycle } from './types'

/** 默认核心技能优先级阈值（可被 config 覆盖） */
let _coreSkillPrioThreshold = 80

/** 设置核心技能优先级阈值（由 dispatcher 在初始化时调用） */
export const setCoreSkillPrioThreshold = (threshold: number): void => {
  _coreSkillPrioThreshold = threshold
}

/**
 * 构建候选技能信息列表
 */
export const buildCandidateMap = (
  allCandidates: SkillDefinition[],
  finalSelection: SkillDefinition[],
  description: string,
): SkillCandidateInfo[] | undefined => {
  const finalIds = new Set(finalSelection.map(s => s.id))
  const result: SkillCandidateInfo[] = []

  for (const skill of allCandidates) {
    const selected = finalIds.has(skill.id)
    let exclusionReason: string | undefined

    if (!selected) {
      if (skill.invocation === SkillInvocation.USER && !skill.triggers.some(t => description.includes(t))) {
        exclusionReason = '仅用户显式调用（SkillInvocation.USER），描述中未包含触发关键词'
      }
      else if (skill.lifecycle === SkillLifecycle.EXPERIMENTAL) {
        exclusionReason = '实验性技能（SkillLifecycle.EXPERIMENTAL），不参与自动调度'
      }
      else if (skill.lifecycle === SkillLifecycle.DEPRECATED) {
        exclusionReason = '已弃用技能（SkillLifecycle.DEPRECATED），不参与自动调度'
      }
      else if (!isActiveSkill(skill)) {
        exclusionReason = `未知生命周期状态（lifecycle=${skill.lifecycle}），不参与自动调度`
      }
      else {
        exclusionReason = '关键词初筛未命中，且 when/globs 条件不满足当前任务上下文'
      }
    }

    result.push({
      skillId: skill.id,
      skillName: skill.name,
      description: skill.description,
      priority: skill.priority,
      selected,
      ...(exclusionReason ? { exclusionReason } : {}),
    })
  }

  return result.some(c => !c.selected) ? result : undefined
}

/**
 * 构建语义选择指令
 */
export const buildSemanticChoiceInstruction = (candidates?: SkillCandidateInfo[]): string | undefined => {
  if (!candidates || candidates.length === 0)
    return undefined

  const excluded = candidates.filter(c => !c.selected)
  const selected = candidates.filter(c => c.selected)

  if (excluded.length === 0)
    return undefined

  const lines: string[] = [
    '## 🔍 语义终筛指令（Matt Pocock 语义选择）',
    '',
    `> 关键词初筛共匹配 ${candidates.length} 个候选技能，其中 ${selected.length} 个进入管线，${excluded.length} 个被过滤器排除。`,
    '> **Matt Pocock 原则**：关键词匹配是初筛，语义理解是终筛。请基于以下候选信息的 description 字段做最终判断。',
    '',
    '### 已选技能（自动加载）',
    '',
  ]

  for (const s of selected) {
    const req = s.priority >= _coreSkillPrioThreshold ? '⭐核心' : '○ 可选'
    lines.push(`- ${req} **${s.skillName}** (\`${s.skillId}\`)：${s.description}`)
  }

  if (excluded.length > 0) {
    lines.push('', '### 被排除的候选（供你审视）', '')
    lines.push('以下技能被过滤器排除，但可能仍适用于当前任务。请阅读 description 后决定：')
    lines.push('')

    for (const s of excluded) {
      lines.push(`- ○ **${s.skillName}** (\`${s.skillId}\`) — ${s.description}`)
      if (s.exclusionReason) {
        lines.push(`  - 排除原因：${s.exclusionReason}`)
      }
    }

    lines.push('')
    lines.push('### 决策指南')
    lines.push('')
    lines.push('1. 如果某个被排除技能的 description 与当前任务高度相关，手动加载它')
    lines.push('2. 如果某个已选技能的 description 与当前任务无关，可以跳过')
    lines.push('3. 优先加载 description 中明确提到当前任务场景的技能')
    lines.push('4. 外部代理技能（externalPath 标记）需确认 ~/.agents/skills/ 路径下 SKILL.md 存在')
  }

  return lines.join('\n')
}
