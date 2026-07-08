/**
 * 管线 IO 契约验证器（Matt Pocock 运行时管线验证）
 *
 * 检查前序技能的 outputs 是否能满足后续技能的 inputs 需求。
 * 与 pipeline.ts（拓扑排序）分离：这是运行时数据流验证，不是编译时图操作。
 */

import type { SkillDefinition } from './types'

/**
 * 验证管线中技能间的 IO 契约兼容性
 */
export const validatePipelineIO = (pipeline: SkillDefinition[][]): string[] => {
  const warnings: string[] = []
  const allSkills = pipeline.flat()

  for (let i = 0; i < allSkills.length; i++) {
    const skill = allSkills[i]
    if (!skill.inputs?.length)
      continue

    const missingInputs: string[] = []
    for (const input of skill.inputs) {
      if (!input.required)
        continue
      const provided = allSkills.slice(0, i).some(s =>
        s.outputs?.some(o => o.name === input.name),
      )
      if (!provided) {
        missingInputs.push(input.name)
      }
    }

    if (missingInputs.length > 0) {
      warnings.push(
        `[skills] ⚠️ IO 契约不满足: "${skill.name}" (${skill.id}) 需要输入 [${missingInputs.join(', ')}]，`
        + `但前序技能未提供对应输出。管线中的 ${allSkills.slice(0, i).map(s => s.id).join(' → ')} 均未声明匹配的 outputs。`,
      )
    }
  }

  return warnings
}
