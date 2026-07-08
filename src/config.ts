/**
 * 框架配置 — 项目通过 defineConfig() 注入
 *
 * 所有项目专属的路径、枚举标签、工作流映射等
 * 均在此配置，框架代码不硬编码任何业务值。
 */

import type { TrackerConfig, WorkflowTemplate } from './types'
import { SkillPhase } from './types'

/**
 * 框架配置选项（项目提供）
 */
export interface SkillsFrameworkOptions {
  /** 项目根目录绝对路径 */
  projectRoot: string

  /** 分类标签映射 (category value → display label) */
  categoryLabels: Record<string, string>

  /** 阶段标签映射 (phase value → display label) */
  phaseLabels?: Partial<Record<SkillPhase, string>>

  /** 任务类型标签映射 (task type → display label) */
  taskLabels: Record<string, string>

  /** 关键词 → 任务类型映射（用于 inferTaskType） */
  keywordTaskMap: Array<{ keywords: string[], task: string }>

  /** 标准管线阶段顺序 */
  standardPipeline?: SkillPhase[]

  /** 管线门控配置 */
  pipelineGateConfig?: Partial<Record<SkillPhase, boolean>>

  /** 核心技能优先级阈值（≥此值为「必用技能」） */
  coreSkillPrioThreshold?: number

  /** PD (Progressive Disclosure) 最大行数限制 */
  pdMaxLines?: number

  /** 输出目标配置 */
  output: {
    /** AGENTS.md 文件路径（相对于 projectRoot） */
    agentsMdPath: string
    /** CONTEXT.md 文件路径（相对于 projectRoot） */
    contextMdPath?: string
    /** skills/ 输出目录（相对于 projectRoot） */
    skillsOutputDir: string
    /** definitions/ 目录（相对于 projectRoot），用于 SKILL.md ruleReference 链接计算 */
    defsDir?: string
  }

  /** 推荐工作流模板（按任务类型） */
  workflowMap?: Partial<Record<string, WorkflowTemplate>>

  /** 使用追踪配置 */
  tracker?: TrackerConfig

  /** 自定义调度管线中间件 */
  pipelineMiddleware?: Array<(skills: import('./types').SkillDefinition[], ctx: Record<string, unknown>) => import('./types').SkillDefinition[]>

  /** 自定义 MODEL 技能注入逻辑（默认：invocation === MODEL 且 active 的技能自动注入） */
  injectModelSkills?: (registry: import('./types').SkillDefinition[]) => import('./types').SkillDefinition[]
}

/** 带默认值的完整配置 */
export interface FrameworkConfig extends Required<Omit<SkillsFrameworkOptions, 'pipelineMiddleware' | 'injectModelSkills' | 'contextMdPath' | 'phaseLabels' | 'pipelineGateConfig' | 'workflowMap' | 'output'>> {
  phaseLabels: Record<string, string>
  pipelineGateConfig: Partial<Record<SkillPhase, boolean>>
  workflowMap: Partial<Record<string, WorkflowTemplate>>
  pipelineMiddleware: SkillsFrameworkOptions['pipelineMiddleware']
  injectModelSkills: SkillsFrameworkOptions['injectModelSkills']
  contextMdPath?: string
  output: Required<SkillsFrameworkOptions['output']>
  defsDir: string
}

export const DEFAULT_CONFIG: Omit<FrameworkConfig, 'projectRoot' | 'categoryLabels' | 'taskLabels' | 'keywordTaskMap' | 'output'> = {
  phaseLabels: {
    [SkillPhase.PRE_TASK]: '前置阶段',
    [SkillPhase.DURING_TASK]: '执行阶段',
    [SkillPhase.POST_TASK]: '后置阶段',
  } as Record<string, string>,
  standardPipeline: [SkillPhase.PRE_TASK, SkillPhase.DURING_TASK, SkillPhase.POST_TASK],
  pipelineGateConfig: {
    [SkillPhase.PRE_TASK]: true,
    [SkillPhase.DURING_TASK]: false,
    [SkillPhase.POST_TASK]: false,
  },
  coreSkillPrioThreshold: 80,
  pdMaxLines: 200,
  tracker: {
    maxRecords: 500,
    storageKey: 'skill_usage_tracker',
    filePath: '.usage-data.json',
    enabled: true,
  },
  workflowMap: {},
  pipelineMiddleware: undefined,
  injectModelSkills: undefined,
  defsDir: '',
}

/**
 * 定义项目技能框架配置
 */
export function defineConfig(options: SkillsFrameworkOptions): FrameworkConfig {
  return mergeConfig(DEFAULT_CONFIG as FrameworkConfig, options)
}

/**
 * 合并默认配置与项目配置（浅合并 + 深层合并 tracker）
 */
export function mergeConfig(defaults: FrameworkConfig, overrides: SkillsFrameworkOptions): FrameworkConfig {
  return {
    ...defaults,
    ...overrides,
    tracker: {
      ...defaults.tracker,
      ...overrides.tracker,
    },
    phaseLabels: {
      ...defaults.phaseLabels,
      ...overrides.phaseLabels,
    },
    pipelineGateConfig: {
      ...defaults.pipelineGateConfig,
      ...overrides.pipelineGateConfig,
    },
    workflowMap: overrides.workflowMap ?? {},
    pipelineMiddleware: overrides.pipelineMiddleware,
    injectModelSkills: overrides.injectModelSkills,
    output: {
      agentsMdPath: overrides.output.agentsMdPath,
      skillsOutputDir: overrides.output.skillsOutputDir,
      contextMdPath: overrides.output.contextMdPath ?? '',
      defsDir: overrides.output.defsDir ?? '',
    },
    defsDir: overrides.output?.defsDir ?? '',
    contextMdPath: overrides.output?.contextMdPath,
  }
}
