/**
 * 技能管理中心 — 调度器（框架通用版）
 *
 * 统一的技能调度入口。传入任务描述，自动匹配适用技能并构建执行管线。
 *
 * 与项目版 dispatcher.ts 的关键区别：
 * - 使用 createDispatcher() 工厂模式，注入 registry API + config
 * - dispatchSkills 变为 async（因为 evaluateConditionalSkill 是 async）
 * - MODEL 技能注入通过 config.injectModelSkills 或默认行为
 * - 工作流模板通过 config.workflowMap 注入
 * - context hint 通过 dispatch options 注入
 * - 追踪通过独立的 tracker API
 */

import type { RegistryAPI } from './registry-base'
import type { FrameworkConfig } from './config'
import type { SkillDefinition, SkillDispatchHints, SkillDispatchResult, SkillPhase } from './types'
import { buildCandidateMap, buildSemanticChoiceInstruction, setCoreSkillPrioThreshold } from './candidates'
import { evaluateConditionalSkill } from './matcher'
import { topologicalSort } from './pipeline'
import { validatePipelineIO } from './pipeline-io'
import { buildGateInfo, buildInheritanceHint, buildWhenGlobsHint, buildWorkflowHint, checkHardDependencies } from './workflow'
import { isActiveSkill, SkillInvocation } from './types'

/** dispatchSkills 的可选参数 */
export interface DispatchOptions {
  /** 当前编辑的文件路径列表 */
  filePaths?: string[]
  /** CONTEXT.md 注入提示文本 */
  contextHint?: string
}

export interface DispatcherAPI {
  /** 根据任务描述调度技能（async） */
  dispatchSkills: (description: string, options?: DispatchOptions) => Promise<SkillDispatchResult>
  /** 获取当前任务的核心技能 */
  getRequiredSkills: (description: string, options?: { filePaths?: string[] }) => Promise<SkillDefinition[]>
  /** 按阶段获取技能 */
  getSkillsByPhase: (phase: SkillPhase) => SkillDefinition[]
}

export function createDispatcher(
  registry: RegistryAPI,
  config: FrameworkConfig,
): DispatcherAPI {
  const { coreSkillPrioThreshold, standardPipeline, pipelineMiddleware, injectModelSkills, workflowMap, pipelineGateConfig, phaseLabels } = config

  // 初始化 candidates 模块的阈值
  setCoreSkillPrioThreshold(coreSkillPrioThreshold)

  // ==================== 管线构建 ====================

  const buildPipeline = (skills: SkillDefinition[]): SkillDefinition[][] => {
    const stages: Map<SkillPhase, SkillDefinition[]> = new Map()
    for (const phase of standardPipeline) stages.set(phase, [])
    for (const skill of skills) {
      const stage = stages.get(skill.phase)
      if (stage) stage.push(skill)
    }
    stages.forEach((stageSkills, phase) => {
      stages.set(phase, topologicalSort(stageSkills))
    })
    return standardPipeline.map(phase => stages.get(phase)!).filter(s => s.length > 0)
  }

  const buildReasoning = (skills: SkillDefinition[], keyword?: string): string => {
    if (skills.length === 0) {
      return keyword
        ? `未找到与"${keyword}"匹配的技能`
        : '未匹配到任何技能'
    }
    const parts: string[] = []
    if (keyword) parts.push(`任务"${keyword}"匹配`)
    const highPrio = skills.filter(s => s.priority >= coreSkillPrioThreshold).map(s => s.name)
    const rest = skills.filter(s => s.priority < coreSkillPrioThreshold).map(s => s.name)
    if (highPrio.length) parts.push(`核心技能(prio≥${coreSkillPrioThreshold}): ${highPrio.join('、')}`)
    if (rest.length) parts.push(`建议加载: ${rest.join('、')}`)
    return parts.join('；')
  }

  const filterUserInvoked = (skills: SkillDefinition[], description: string): SkillDefinition[] => {
    return skills.filter((skill) => {
      if (skill.invocation !== SkillInvocation.USER) return true
      if (skill.triggers.length === 0) {
        console.warn(
          `[skills] ⚠️ USER 技能 "${skill.name}" (${skill.id}) 的 triggers 为空，永远无法自动匹配。`,
        )
        return false
      }
      return skill.triggers.some(trigger => description.includes(trigger))
    })
  }

  // ==================== 公开调度接口 ====================

  const dispatchSkills = async (
    description: string,
    options?: DispatchOptions,
  ): Promise<SkillDispatchResult> => {
    const filePaths = options?.filePaths ?? []
    const contextHint = options?.contextHint
    const allDefs = registry.getRegistry()
    const taskType = registry.inferTaskType(description)

    let skills: SkillDefinition[]
    if (taskType) {
      skills = registry.querySkills({ task: taskType })
      const keywordSkills = registry.querySkills({ keyword: description })
      const existingIds = new Set(skills.map(s => s.id))
      for (const ks of keywordSkills) {
        if (!existingIds.has(ks.id)) {
          skills.push(ks)
          existingIds.add(ks.id)
        }
      }
    }
    else {
      skills = registry.querySkills({ keyword: description })
    }

    const allCandidates = [...skills]
    skills = filterUserInvoked(skills, description)
    skills = skills.filter(isActiveSkill)

    // MODEL 技能注入
    if (injectModelSkills) {
      const injected = injectModelSkills(allDefs)
      for (const ms of injected) {
        if (!skills.some(s => s.id === ms.id)) skills.push(ms)
      }
    }
    else {
      const modelSkills = allDefs.filter(s => s.invocation === SkillInvocation.MODEL && isActiveSkill(s))
      for (const ms of modelSkills) {
        if (!skills.some(s => s.id === ms.id)) skills.push(ms)
      }
    }

    // when/globs 条件扩展（async）
    const pipelineIds = new Set(skills.map(s => s.id))
    const whenGlobsSkills = allDefs.filter(s =>
      (s.when || s.globs?.length) && !pipelineIds.has(s.id) && isActiveSkill(s),
    )

    if (whenGlobsSkills.length > 0) {
      for (const ws of whenGlobsSkills) {
        allCandidates.push(ws)
        if (await evaluateConditionalSkill(ws, description, filePaths)) {
          if (ws.invocation !== SkillInvocation.USER) {
            skills.push(ws)
          }
        }
      }
    }

    skills.sort((a, b) => b.priority - a.priority)

    // 管线中间件
    if (pipelineMiddleware) {
      for (const mw of pipelineMiddleware) {
        skills = mw(skills, { description, taskType, filePaths })
      }
    }

    const registryIdSet = new Set(allDefs.map(s => s.id))
    const missingDeps = checkHardDependencies(skills, registryIdSet, allDefs)
    const pipeline = buildPipeline(skills)

    const ioWarnings = validatePipelineIO(pipeline)
    for (const w of ioWarnings) console.warn(w)

    const candidateMap = buildCandidateMap(allCandidates, skills, description)
    const semanticChoiceInstruction = buildSemanticChoiceInstruction(candidateMap)

    const hints: SkillDispatchHints = {
      context: contextHint,
      gates: buildGateInfo(pipeline, pipelineGateConfig, standardPipeline, phaseLabels),
      missingDependencies: missingDeps.length > 0 ? missingDeps : undefined,
      workflow: buildWorkflowHint(taskType, workflowMap) || undefined,
      candidateMap,
      semanticChoice: semanticChoiceInstruction,
      whenGlobs: buildWhenGlobsHint(skills),
      inheritance: buildInheritanceHint(skills),
    }

    const hasAnyHint = Object.values(hints).some(v => v !== undefined)
    return {
      skills,
      pipeline,
      reasoning: buildReasoning(skills, description),
      hints: hasAnyHint ? hints : undefined,
    }
  }

  const getRequiredSkills = async (
    description: string,
    options?: { filePaths?: string[] },
  ): Promise<SkillDefinition[]> => {
    const taskType = registry.inferTaskType(description)
    let skills = taskType
      ? registry.querySkills({ task: taskType })
      : registry.querySkills({ keyword: description })
    return skills.filter(s => s.priority >= coreSkillPrioThreshold && isActiveSkill(s))
  }

  const getSkillsByPhase = (phase: SkillPhase): SkillDefinition[] =>
    registry.querySkills({ phase })

  return { dispatchSkills, getRequiredSkills, getSkillsByPhase }
}
