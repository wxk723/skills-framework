/**
 * 技能组合 — Matt Pocock 风格的组合工具
 *
 * 让技能通过组合基础 Skill 来构建，而非编写长段过程式代码。
 * compose() 返回 SkillBuilder，支持链式调用覆盖任何基础技能属性（包括 category/phase）。
 *
 * 与项目版 compose.ts 的关键区别：
 * - 导入路径改为框架内部路径
 * - SkillCategory 已是开放 string 类型
 */

import type { SkillBuilder } from './builder'
import type { SkillDefinition } from './types'
import { defineSkill } from './builder'
import { SkillInvocation, SkillLifecycle } from './types'

/**
 * 验证组合基础的兼容性
 */
const validateCompose = (id: string, bases: SkillDefinition[], primary: SkillDefinition): void => {
  const uniquePhases = new Set(bases.map(b => b.phase))
  if (uniquePhases.size > 1) {
    console.warn(
      `[skills:compose] ⚠️ 技能 "${id}" 组合的基础技能具有不同 phase: ${Array.from(uniquePhases).join(', ')}。`
      + ` compose 仅继承 primary (${primary.phase}) 的 phase，其他基础技能的 phase 将被忽略。`
      + ` 建议通过链式调用 .at() 显式声明组合技能的 phase。`,
    )
  }

  const baseVersions = bases.map(b => b.version).filter(Boolean) as string[]
  if (baseVersions.length >= 2) {
    const majors = new Set(baseVersions.map(v => v.split('.')[0]))
    if (majors.size > 1) {
      console.warn(
        `[skills:compose] ⚠️ 技能 "${id}" 组合的基础技能具有不兼容的主版本号: ${baseVersions.join(', ')}。`,
      )
    }
  }
}

/**
 * 通过扩展基础技能来创建新技能
 *
 * @param id   新技能 ID
 * @param name 新技能名称
 * @param bases 基础技能列表（按顺序合并）
 * @returns SkillBuilder 实例（可继续链式配置，覆盖任何属性）
 */
export function compose(id: string, name: string, ...bases: SkillDefinition[]): SkillBuilder {
  const builder = defineSkill(id, name)

  if (bases.length === 0)
    return builder

  const primary = bases[0]

  // 1. 从主基础继承核心属性
  builder
    .in(primary.category)
    .at(primary.phase)
    .desc(primary.description)
    .prio(primary.priority)
    .after(...primary.dependencies)
    .invokedBy(primary.invocation ?? SkillInvocation.BOTH)

  // 2. 记录继承关系
  builder.extends(...bases.map(b => b.id))

  // 3. 通过 builder.merge() 继承标量 + 合并集合字段
  for (const base of bases) {
    const temp = defineSkill(base.id, base.name)
    if (base.loadHint)
      temp.hint(base.loadHint)
    if (base.externalPath)
      temp.externalPath(base.externalPath)
    if (base.ruleReference)
      temp.rulesFile(base.ruleReference)
    if (base.version)
      temp.ver(base.version)
    if (base.deprecated)
      temp.deprecated(base.deprecated.since, base.deprecated.replacedBy, base.deprecated.migration)
    if (base.triggers.length)
      temp.on(...base.triggers)
    if (base.applicableTasks.length)
      temp.forTask(...base.applicableTasks)
    if (base.dependencies.length)
      temp.after(...base.dependencies)
    if (base.antiPatterns?.length)
      temp.anti(...base.antiPatterns)
    if (base.tags?.length)
      temp.tags(...base.tags)
    if (base.globs?.length)
      temp.globs(...base.globs)
    if (base.examples?.length)
      temp.eg(...base.examples)
    if (base.sections?.length)
      temp.withRules(base.sections)
    if (base.when) {
      const w = base.when
      temp.when(Array.isArray(w) ? w : [w])
    }
    if (base.inputs?.length)
      temp.inputs(...base.inputs)
    if (base.outputs?.length)
      temp.outputs(...base.outputs)
    if (base.lifecycle && base.lifecycle !== SkillLifecycle.ACTIVE)
      temp.lifecycle(base.lifecycle)

    builder.merge(temp)
  }

  // 4. 兼容性验证
  validateCompose(id, bases, primary)

  return builder
}

/**
 * 创建一个「变体」技能：完全继承基类，只修改特定属性
 */
export function variant(
  id: string,
  name: string,
  base: SkillDefinition,
  configure: (b: SkillBuilder) => SkillBuilder,
): SkillDefinition {
  const builder = compose(id, name, base)
  return configure(builder).build()
}
