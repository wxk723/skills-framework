/**
 * 技能管线工具 — 拓扑排序 + 循环依赖检测
 *
 * 共享模块，被 dispatcher.ts 和 health.ts 复用。
 * 遵循 Matt Pocock DRY 原则：提取共享 buildDependencyGraph + runKahnTopoSort
 * 作为 single source of truth，topologicalSort 和 detectCycles 均在其上构建。
 */

import type { SkillDefinition } from './types'

// ==================== 共享内核：依赖图构造 + Kahn 拓扑消解 ====================

/** Kahn 消解结果 */
interface KahnResult {
  sorted: string[]
  remaining: string[]
  adjacency: Map<string, string[]>
}

/**
 * 构造依赖图并运行 Kahn 拓扑消解（共享内核）
 */
const runKahnTopoSort = (
  nodes: Pick<SkillDefinition, 'id' | 'dependencies'>[],
  idSet: Set<string>,
): KahnResult => {
  const nodeIds = nodes.map(n => n.id)
  const inDegree = new Map<string, number>()
  const adjacency = new Map<string, string[]>()

  for (const id of nodeIds) {
    inDegree.set(id, 0)
    adjacency.set(id, [])
  }

  for (const node of nodes) {
    for (const dep of node.dependencies) {
      if (idSet.has(dep)) {
        adjacency.get(dep)!.push(node.id)
        inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1)
      }
    }
  }

  const queue = nodeIds.filter(id => inDegree.get(id) === 0)
  const sorted: string[] = []

  while (queue.length > 0) {
    const id = queue.shift()!
    sorted.push(id)
    for (const next of adjacency.get(id) ?? []) {
      const d = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, d)
      if (d === 0)
        queue.push(next)
    }
  }

  const remaining = sorted.length < nodeIds.length
    ? nodeIds.filter(id => !sorted.includes(id))
    : []

  return { sorted, remaining, adjacency }
}

// ==================== 公开 API ====================

/**
 * 对技能列表进行依赖拓扑排序（Kahn 算法）
 */
export const topologicalSort = (
  skills: SkillDefinition[],
  idSet?: Set<string>,
): SkillDefinition[] => {
  if (skills.length <= 1)
    return skills

  const skillIdSet = idSet ?? new Set(skills.map(s => s.id))
  const skillMap = new Map(skills.map(s => [s.id, s]))
  const { sorted } = runKahnTopoSort(skills, skillIdSet)

  if (sorted.length < skills.length) {
    const unresolved = skills.filter(s => !sorted.includes(s.id))
    console.warn(
      `[skills] ⚠️ 技能管线存在循环依赖，以下技能无法排序: ${unresolved.map(s => s.id).join(', ')}。已回退为原始顺序。`,
    )
    return skills
  }

  return sorted.map(id => skillMap.get(id)!)
}

/**
 * 检测技能间的循环依赖（Kahn 消解 + DFS 找环）
 */
export const detectCycles = (
  skills: Pick<SkillDefinition, 'id' | 'dependencies'>[],
  registeredIds: Set<string>,
): string[][] => {
  if (skills.length <= 1)
    return []

  const { remaining } = runKahnTopoSort(skills, registeredIds)

  if (remaining.length === 0)
    return []

  const cycles: string[][] = []
  const visited = new Set<string>()
  const recStack = new Set<string>()

  const dfs = (node: string, path: string[]): boolean => {
    visited.add(node)
    recStack.add(node)
    path.push(node)

    const skill = skills.find(s => s.id === node)
    for (const dep of skill?.dependencies ?? []) {
      if (!registeredIds.has(dep))
        continue
      if (!visited.has(dep)) {
        if (dfs(dep, [...path]))
          return true
      }
      else if (recStack.has(dep)) {
        const cycleStart = path.indexOf(dep)
        cycles.push(path.slice(cycleStart))
      }
    }

    recStack.delete(node)
    return cycles.length > 0
  }

  for (const id of remaining) {
    if (!visited.has(id))
      dfs(id, [])
  }

  return cycles
}
