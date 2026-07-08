import type { RegistryAPI } from './registry-base'
import type { DispatcherAPI, DispatchOptions } from './dispatcher'
import type { TrackerAPI } from './tracker'
import type { SyncEngineAPI } from './sync-engine'
import type {
  SkillDispatchResult,
  SkillDefinition,
  SkillQueryOptions,
  ExternalSkillInfo,
  SkillUsageRecord,
  SkillUsageStats,
  UsageOverview,
  TrackerConfig,
} from './types'
import type { SkillPhase } from './types'

/**
 * SkillFacade — 统一门面接口
 *
 * 将所有子系统的 API 聚合为一个扁平接口，消除调用方对 .bind() 样板代码的需求。
 * 使用者只需调用 createSkillFacade() 创建实例，即可直接调用所有方法。
 */
export interface SkillFacade {
  // ── Dispatcher ──
  dispatchSkills(description: string, options?: DispatchOptions): Promise<SkillDispatchResult>
  getRequiredSkills(description: string, options?: { filePaths?: string[] }): Promise<SkillDefinition[]>
  getSkillsByPhase(phase: SkillPhase): SkillDefinition[]

  // ── Registry ──
  getSkillById(id: string): SkillDefinition | undefined
  querySkills(opts?: SkillQueryOptions): SkillDefinition[]
  inferTaskType(description: string): string | undefined
  detectTriggerConflicts(): { keyword: string; skills: string[] }[]
  listExternalSkills(): ExternalSkillInfo[]
  runConsistencyChecks(): void
  invalidateIndex(): void

  // ── Tracker ──
  configureTracker(config: Partial<TrackerConfig>): void
  getUsageRecords(): SkillUsageRecord[]
  getSkillStats(skillId: string): SkillUsageStats | undefined
  getUsageOverview(): UsageOverview
  getTaskSkillHeatmap(): Array<{
    taskType: string
    totalDispatches: number
    skillCounts: Array<{ skillId: string; skillName: string; count: number }>
  }>
  clearTracker(): void
  forcePersist(): void
  exportRecordsToJson(): string
  loadRecordsFromJson(json: string): void
  exportUsageReport(): string
  getQuickStats(): string

  // ── SyncEngine ──
  syncAllRules(): void
}

/**
 * 创建 SkillFacade 实例
 *
 * 将 registry、dispatcher、tracker、syncEngine 四个子系统的 API 绑定到统一的
 * 门面对象上，调用方无需手动 .bind() 每个方法。
 */
export const createSkillFacade = (
  registry: RegistryAPI,
  dispatcher: DispatcherAPI,
  tracker: TrackerAPI,
  syncEngine: SyncEngineAPI,
): SkillFacade => ({
  dispatchSkills: dispatcher.dispatchSkills.bind(dispatcher),
  getRequiredSkills: dispatcher.getRequiredSkills.bind(dispatcher),
  getSkillsByPhase: dispatcher.getSkillsByPhase.bind(dispatcher),
  getSkillById: registry.getSkillById.bind(registry),
  querySkills: registry.querySkills.bind(registry),
  inferTaskType: registry.inferTaskType.bind(registry),
  detectTriggerConflicts: registry.detectTriggerConflicts.bind(registry),
  listExternalSkills: registry.listExternalSkills.bind(registry),
  runConsistencyChecks: registry.runConsistencyChecks.bind(registry),
  invalidateIndex: registry.invalidateIndex.bind(registry),
  configureTracker: tracker.configureTracker.bind(tracker),
  getUsageRecords: tracker.getUsageRecords.bind(tracker),
  getSkillStats: tracker.getSkillStats.bind(tracker),
  getUsageOverview: tracker.getUsageOverview.bind(tracker),
  getTaskSkillHeatmap: tracker.getTaskSkillHeatmap.bind(tracker),
  clearTracker: tracker.clearTracker.bind(tracker),
  forcePersist: tracker.forcePersist.bind(tracker),
  exportRecordsToJson: tracker.exportRecordsToJson.bind(tracker),
  loadRecordsFromJson: tracker.loadRecordsFromJson.bind(tracker),
  exportUsageReport: tracker.exportUsageReport.bind(tracker),
  getQuickStats: tracker.getQuickStats.bind(tracker),
  syncAllRules: syncEngine.syncAll.bind(syncEngine),
})
