/**
 * @wxk723/skills-framework — 技能调度框架
 *
 * 基于 Matt Pocock Skills 三源模型的通用技能管理系统。
 * 任何项目均可通过 defineConfig() 注入专属配置来使用这套技能调度+同步体系。
 *
 * ## 核心模块
 *
 * - **types**       — 核心类型定义（SkillDefinition, SkillPhase, SkillInvocation 等）
 * - **config**      — 框架配置（defineConfig, FrameworkConfig）
 * - **builder**     — 技能构建器（defineSkill, SkillBuilder）
 * - **compose**     — 技能组合工具（compose, variant）
 * - **pipeline**    — 管线拓扑排序 + 循环检测
 * - **pipeline-io** — IO 契约验证
 * - **matcher**     — 条件加载匹配引擎（when/globs 异步匹配）
 * - **candidates**  — 候选技能语义选择
 * - **workflow**    — 工作流提示生成
 * - **registry**    — 注册表工厂（createRegistry）
 * - **dispatcher**  — 调度器工厂（createDispatcher, async dispatchSkills）
 * - **tracker**     — 使用追踪器工厂（createTracker）
 * - **sync-engine** — 同步引擎工厂（createSyncEngine）
 * - **generators**  — 生成器（SKILL.md / AGENTS.md / 校验器）
 *
 * ## 快速开始
 *
 * ```ts
 * import { defineConfig, createRegistry, createDispatcher, createTracker, createSyncEngine } from '@wxk723/skills-framework'
 *
 * // 1. 定义项目配置
 * const config = defineConfig({
 *   projectRoot: __dirname,
 *   categoryLabels: { engineering: '工程纪律', business: '业务领域' },
 *   taskLabels: { 'create-page': '创建页面', 'bug-fix': 'Bug 修复' },
 *   keywordTaskMap: [
 *     { keywords: ['创建页面'], task: 'create-page' },
 *     { keywords: ['bug', '修复'], task: 'bug-fix' },
 *   ],
 *   output: { agentsMdPath: 'AGENTS.md', skillsOutputDir: 'skills' },
 * })
 *
 * // 2. 创建注册表
 * const registry = createRegistry([...mySkills], config)
 *
 * // 3. 创建调度器
 * const dispatcher = createDispatcher(registry, config)
 *
 * // 4. 调度技能
 * const result = await dispatcher.dispatchSkills('创建商品详情页面')
 * ```
 */

// ── 类型 ──
export type {
  ChangelogEntry,
  DeprecationInfo,
  ExternalSkillInfo,
  MissingDependency,
  PipelineGateInfo,
  SkillCandidateInfo,
  SkillDefinition,
  SkillDispatchHints,
  SkillDispatchResult,
  SkillExample,
  SkillHealthStatus,
  SkillIO,
  SkillMatchDetail,
  SkillQueryOptions,
  SkillSection,
  SkillUsageRecord,
  SkillUsageStats,
  TrackerConfig,
  UsageOverview,
  WorkflowStep,
  WorkflowTemplate,
} from './types'

export {
  isActiveSkill,
  RuleStrength,
  SkillInvocation,
  SkillLifecycle,
  SkillPhase,
} from './types'

// ── 配置 ──
export {
  DEFAULT_CONFIG,
  defineConfig,
  mergeConfig,
} from './config'
export type { FrameworkConfig, SkillsFrameworkOptions } from './config'

// ── 构建器 ──
export {
  SkillBuilder,
  defineSkill,
} from './builder'

// ── 组合工具 ──
export {
  compose,
  variant,
} from './compose'

// ── 管线 ──
export {
  detectCycles,
  topologicalSort,
} from './pipeline'

// ── 管线 IO ──
export {
  validatePipelineIO,
} from './pipeline-io'

// ── 匹配引擎 ──
export {
  evaluateConditionalSkill,
  evaluateWhenCondition,
  matchGlobs,
} from './matcher'

// ── 候选技能 ──
export {
  buildCandidateMap,
  buildSemanticChoiceInstruction,
  setCoreSkillPrioThreshold,
} from './candidates'

// ── 工作流 ──
export {
  buildGateInfo,
  buildInheritanceHint,
  buildWhenGlobsHint,
  buildWorkflowHint,
  checkHardDependencies,
} from './workflow'

// ── 注册表 ──
export { createRegistry } from './registry-base'
export type { RegistryAPI } from './registry-base'

// ── 调度器 ──
export { createDispatcher } from './dispatcher'
export type { DispatcherAPI, DispatchOptions } from './dispatcher'

// ── 追踪器 ──
export { createTracker } from './tracker'
export type { TrackerAPI } from './tracker'

// ── 同步引擎 ──
export { createSyncEngine } from './sync-engine'
export type { SyncEngineAPI } from './sync-engine'

// ── 健康检查器 ──
export { createHealthChecker } from './health-checker'
export type { HealthCheckerAPI, HealthCheckerOptions, HealthIssue } from './health-checker'

// ── 会话追踪器 ──
export { createSessionTracker } from './session-tracker'
export type { SessionTrackerAPI, SessionTrackerOptions, SessionRecord } from './session-tracker'

// ── 生成器 ──
export {
  findProjectRoot,
  generateSkillGuide,
  generateSkillMd,
  hasUnclosedCodeBlocks,
  validateAllSkillMds,
  validateSkillMd,
} from './generators/index'
export type { SkillMdGeneratorOptions, SkillMdValidationResult } from './generators/index'

// ── 技能门面 ──
export { createSkillFacade } from './facade'
export type { SkillFacade } from './facade'
