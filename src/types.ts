/**
 * 技能管理中心 — 类型定义（框架通用版）
 *
 * Matt Pocock 风格：类型最小化，只定义路由层需要知道的信息。
 * 复杂规则内容通过 `ruleReference` 外置到独立定义文件中。
 *
 * 与项目版 types.ts 的关键区别：
 * - `SkillCategory` 和 `TaskTrigger` 从 enum 改为开放 string 类型
 * - 保留 SkillPhase、SkillInvocation、SkillLifecycle、RuleStrength 为通用枚举
 */

// ==================== 通用枚举（保留，跨项目通用概念） ====================

/** 技能应用阶段 */
export enum SkillPhase {
  PRE_TASK = 'pre-task',
  DURING_TASK = 'during-task',
  POST_TASK = 'post-task',
}

/** 技能阶段字面量（开放类型，便于扩展，Matt Pocock 推荐 string union） */
export type SkillPhaseValue = `${SkillPhase}`

/**
 * 技能调用方式（Matt Pocock 核心概念）
 *
 * - `user`：仅当用户显式调用时激活（如「生成 PRD」「帮我创建技能」）
 *   模型不会自动匹配，避免在不必要时加载
 * - `model`：仅由 AI 模型根据任务上下文自动匹配，用户无需感知
 * - `both`（默认）：两种方式均可触发
 */
export enum SkillInvocation {
  USER = 'user',
  MODEL = 'model',
  BOTH = 'both',
}

/**
 * 技能生命周期状态（Matt Pocock Skills 核心概念）
 *
 * - `ACTIVE`：正式技能，自动参与调度
 * - `EXPERIMENTAL`：实验性技能，不参与自动调度
 * - `DEPRECATED`：已弃用技能，不参与自动调度
 */
export enum SkillLifecycle {
  ACTIVE = 'active',
  EXPERIMENTAL = 'experimental',
  DEPRECATED = 'deprecated',
}

// ==================== 工具类型 ====================

/**
 * 判断技能是否为活跃状态（可参与调度）
 *
 * 封装 `lifecycle === undefined || lifecycle === ACTIVE` 的重复判断，
 * 确保所有模块使用统一的生命周期语义。
 */
export const isActiveSkill = (skill: { lifecycle?: SkillLifecycle }): boolean =>
  skill.lifecycle === undefined || skill.lifecycle === SkillLifecycle.ACTIVE

// ==================== 核心类型 ====================

/**
 * RFC 风格规则强度标记（Matt Pocock 推荐）
 */
export enum RuleStrength {
  MUST = 'MUST',
  SHOULD = 'SHOULD',
  COULD = 'COULD',
}

/** 规则章节 — 标题 + Markdown 内容 */
export interface SkillSection {
  title: string
  content: string
  /** RFC 风格规则强度（可选），默认 SHOULD */
  strength?: RuleStrength
}

/** 技能示例 — 帮助 AI 理解期望的输入/输出格式 */
export interface SkillExample {
  input: string
  output: string
}

/** 结构化输入/输出契约 */
export interface SkillIO {
  name: string
  description: string
  required?: boolean
}

/** 技能弃用信息 */
export interface DeprecationInfo {
  since: string
  replacedBy?: string
  migration?: string
}

/** 技能分类 — 开放 string 类型，项目通过 config 定义自己的分类集 */
export type SkillCategory = string

/** 任务触发器 — 开放 string 类型，项目通过 config 定义自己的任务类型 */
export type TaskTrigger = string

/** 技能定义 */
export interface SkillDefinition {
  id: string
  name: string
  category: SkillCategory
  phase: SkillPhase
  description: string
  triggers: string[]
  applicableTasks: TaskTrigger[]
  dependencies: string[]
  priority: number
  /** AI 加载提示文本（纯提示用途，不参与结构检测） */
  loadHint?: string
  /** 外部技能路径（相对于 ~ 目录） */
  externalPath?: string
  /** 规则章节（轻量技能直接内联） */
  sections?: SkillSection[]
  /** 外部规则文件路径 */
  ruleReference?: string
  /** 技能版本号（语义化版本，必填） */
  version: string
  /** 条件加载规则（human-readable） */
  when?: string | string[]
  /** 文件匹配模式（glob patterns） */
  globs?: string[]
  /** 多维标签 */
  tags?: string[]
  /** 继承关系 */
  parentSkills?: string[]
  /** 结构化输入契约 */
  inputs?: SkillIO[]
  /** 结构化输出契约 */
  outputs?: SkillIO[]
  /** 调用方式（默认 `both`） */
  invocation?: SkillInvocation
  /** 反模式 */
  antiPatterns?: string[]
  /** 输入/输出示例 */
  examples?: SkillExample[]
  /** 弃用信息 */
  deprecated?: DeprecationInfo
  /** 生命周期状态（默认 ACTIVE） */
  lifecycle?: SkillLifecycle
  /** 变更审计记录 */
  changelog?: ChangelogEntry[]
}

/** 技能健康检查单项状态 */
export interface SkillHealthStatus {
  id: string
  name: string
  lifecycle: SkillLifecycle
  ver: boolean
  verNum: string
  anti: boolean
  eg: boolean
  depsOk: boolean
  ruleFileOk: boolean
  deprecated: boolean
  pdOk: boolean
  mdPdOk: boolean
  ioOk: boolean
  globsOk: boolean
  tagsOk: boolean
}

/** 查询选项 */
export interface SkillQueryOptions {
  category?: SkillCategory
  phase?: SkillPhase
  task?: TaskTrigger
  keyword?: string
  lifecycle?: SkillLifecycle
  /** 按多维标签过滤（交集匹配） */
  tags?: string[]
  /** 注入自定义技能注册表 */
  registry?: SkillDefinition[]
}

/** 管线门控信息 */
export interface PipelineGateInfo {
  enabled: boolean
  stages: Record<SkillPhase, boolean>
  instruction: string
}

/** 未满足的依赖信息 */
export interface MissingDependency {
  skillId: string
  skillName: string
  depId: string
  isExternal: boolean
}

/** 候选技能信息 — 供 AI 做最终语义选择 */
export interface SkillCandidateInfo {
  skillId: string
  skillName: string
  description: string
  priority: number
  selected: boolean
  exclusionReason?: string
}

/** 调度提示（深模块：8 个 hint 字段收敛为 1 个对象） */
export interface SkillDispatchHints {
  context?: string
  gates?: PipelineGateInfo
  missingDependencies?: MissingDependency[]
  workflow?: string
  candidateMap?: SkillCandidateInfo[]
  semanticChoice?: string
  whenGlobs?: string
  inheritance?: string
}

/** 调度结果 */
export interface SkillDispatchResult {
  skills: SkillDefinition[]
  pipeline: SkillDefinition[][]
  reasoning: string
  hints?: SkillDispatchHints
}

// ==================== 推荐工作流模板 ====================

/** 工作流步骤定义 */
export interface WorkflowStep {
  skillId: string
  required: boolean
  phase: SkillPhase
  description: string
}

/** 推荐工作流模板 */
export interface WorkflowTemplate {
  name: string
  description: string
  steps: WorkflowStep[]
}

// ==================== 使用追踪 ====================

/** 匹配技能详情 */
export interface SkillMatchDetail {
  id: string
  name: string
  description: string
}

export interface SkillUsageRecord {
  id: string
  timestamp: number
  taskDescription: string
  taskType?: TaskTrigger
  matchedSkills: SkillMatchDetail[]
}

export interface SkillUsageStats {
  skillId: string
  skillName: string
  description: string
  matchCount: number
  lastMatchedAt?: number
  taskDistribution: Record<string, number>
  /** @deprecated 自 v2.2 起保留向后兼容，始终为 false */
  required: boolean
  priority: number
}

export interface UsageOverview {
  totalDispatches: number
  daysTracked: number
  skillStats: SkillUsageStats[]
  deadSkills: SkillUsageStats[]
  suggestPromote: SkillUsageStats[]
  suggestDemote: SkillUsageStats[]
}

export interface TrackerConfig {
  maxRecords?: number
  storageKey?: string
  filePath?: string
  enabled?: boolean
}

// ==================== 变更审计 ====================

/** 技能变更记录 */
export interface ChangelogEntry {
  version: string
  date: string
  change: string
}

// ==================== 外部技能管理 ====================

/** 外部技能信息 */
export interface ExternalSkillInfo {
  id: string
  name: string
  installHint: string
  dependedBy: string[]
  externalPath?: string
}
