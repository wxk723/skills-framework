/**
 * Skill Builder — Matt Pocock 风格的流式 API
 *
 * 每个方法都是纯函数式的微小操作，返回 this 以支持链式调用。
 * 类型安全贯穿全过程：每个步骤都有完整的类型推断。
 *
 * 与项目版 builder.ts 的关键区别：
 * - SkillCategory 现在是 string 类型，不再是 enum
 * - 默认 category 为 'engineering'（原是 SkillCategory.ENGINEERING）
 */

import type { ChangelogEntry, DeprecationInfo, SkillDefinition, SkillExample, SkillIO, SkillSection, TaskTrigger } from './types'
import { SkillInvocation, SkillLifecycle, SkillPhase, type SkillCategory } from './types'

/**
 * SkillBuilder._def 的内部类型
 */
type SkillBuilderDef = Partial<Omit<SkillDefinition, 'deprecated'>> & {
  id: string
  name: string
  category: SkillCategory
  phase: SkillPhase
  description: string
  triggers: string[]
  applicableTasks: TaskTrigger[]
  dependencies: string[]
  priority: number
  invocation: SkillInvocation
  lifecycle: SkillLifecycle
  /** 内部暂存 build() 时映射到 SkillDefinition.deprecated */
  deprecatedInfo?: DeprecationInfo
}

/** build() 方法的选项 */
export interface BuildOptions {
  /** 是否启用严格模式（缺失必填字段报错而非警告） */
  strict?: boolean
}

/**
 * 创建一个技能定义（流式 Builder 入口）
 * @param id   技能唯一标识（与 CodeBuddy skill name 一致）
 * @param name 显示名称
 */
export function defineSkill(id: string, name: string): SkillBuilder {
  return new SkillBuilder({ id, name })
}

/**
 * 技能 Builder 类
 */
export class SkillBuilder {
  private _def: SkillBuilderDef
  /** 标记 priority 是否显式设置 */
  private _prioritySet = false

  constructor(base: Pick<SkillDefinition, 'id' | 'name'>) {
    this._def = {
      ...base,
      category: 'engineering', // 默认分类（开放 string 类型）
      phase: SkillPhase.DURING_TASK,
      description: '',
      triggers: [],
      applicableTasks: [],
      dependencies: [],
      priority: 50,
      invocation: SkillInvocation.BOTH,
      lifecycle: SkillLifecycle.ACTIVE,
      version: undefined,
      loadHint: undefined,
      sections: undefined,
      ruleReference: undefined,
      antiPatterns: undefined,
      examples: undefined,
      deprecatedInfo: undefined,
    }
  }

  /** 设置分类 */
  in(category: SkillCategory): this {
    this._def.category = category
    return this
  }

  /** 设置应用阶段 */
  at(phase: SkillPhase): this {
    this._def.phase = phase
    return this
  }

  /** 设置功能描述 */
  desc(description: string): this {
    this._def.description = description
    return this
  }

  /** 设置触发关键词列表 */
  on(...triggers: string[]): this {
    this._def.triggers = triggers
    return this
  }

  /** 追加触发关键词 */
  alsoOn(...triggers: string[]): this {
    this._def.triggers = [...this._def.triggers, ...triggers]
    return this
  }

  /** 设置适用的任务类型 */
  forTask(...tasks: TaskTrigger[]): this {
    this._def.applicableTasks = tasks
    return this
  }

  /** 追加任务类型 */
  alsoFor(...tasks: TaskTrigger[]): this {
    const existing = new Set(this._def.applicableTasks)
    tasks.forEach(t => existing.add(t))
    this._def.applicableTasks = Array.from(existing)
    return this
  }

  /** 设置依赖技能 ID */
  after(...deps: string[]): this {
    this._def.dependencies = deps
    return this
  }

  /** 追加依赖 */
  alsoAfter(...deps: string[]): this {
    const existing = new Set(this._def.dependencies)
    deps.forEach(d => existing.add(d))
    this._def.dependencies = Array.from(existing)
    return this
  }

  /** 设置优先级（数字越大越优先，默认 50） */
  prio(n: number): this {
    this._def.priority = n
    this._prioritySet = true
    return this
  }

  /** 设置 AI 加载提示文本 */
  hint(text: string): this {
    this._def.loadHint = text
    return this
  }

  /** 设置外部技能路径 */
  externalPath(path: string): this {
    this._def.externalPath = path
    return this
  }

  /** 设置技能版本号 */
  ver(version: string): this {
    this._def.version = version
    return this
  }

  /** 设置调用方式 */
  invokedBy(type: SkillInvocation): this {
    this._def.invocation = type
    return this
  }

  /** 设置反模式 */
  anti(...patterns: string[]): this {
    this._def.antiPatterns = patterns
    return this
  }

  /** 追加反模式 */
  alsoAnti(...patterns: string[]): this {
    this._def.antiPatterns = [...(this._def.antiPatterns ?? []), ...patterns]
    return this
  }

  /** 设置输入/输出示例 */
  eg(...examples: SkillExample[]): this {
    this._def.examples = examples
    return this
  }

  /** 追加示例 */
  alsoEg(...examples: SkillExample[]): this {
    this._def.examples = [...(this._def.examples ?? []), ...examples]
    return this
  }

  /** 标记技能为已弃用 */
  deprecated(since: string, replacedBy?: string, migration?: string): this {
    this._def.deprecatedInfo = { since, replacedBy, migration }
    this._def.lifecycle = SkillLifecycle.DEPRECATED
    return this
  }

  /** 设置技能生命周期状态 */
  lifecycle(state: SkillLifecycle): this {
    this._def.lifecycle = state
    return this
  }

  /** 引用外部规则文件 */
  rulesFile(path: string): this {
    this._def.ruleReference = path
    return this
  }

  /** 内联规则章节 */
  withRules(sections: SkillSection[]): this {
    this._def.sections = sections
    return this
  }

  /** 设置条件加载规则 */
  when(condition: string | string[]): this {
    this._def.when = condition
    return this
  }

  /** 设置文件匹配模式 */
  globs(...patterns: string[]): this {
    this._def.globs = patterns
    return this
  }

  /** 追加文件匹配模式 */
  alsoGlobs(...patterns: string[]): this {
    this._def.globs = [...(this._def.globs ?? []), ...patterns]
    return this
  }

  /** 设置多维标签 */
  tags(...tags: string[]): this {
    this._def.tags = tags
    return this
  }

  /** 追加标签 */
  alsoTags(...tags: string[]): this {
    this._def.tags = [...(this._def.tags ?? []), ...tags]
    return this
  }

  /** 设置结构化输入契约 */
  inputs(...inputs: SkillIO[]): this {
    this._def.inputs = inputs
    return this
  }

  /** 设置结构化输出契约 */
  outputs(...outputs: SkillIO[]): this {
    this._def.outputs = outputs
    return this
  }

  /** 设置继承关系 */
  extends(...parentIds: string[]): this {
    this._def.parentSkills = parentIds
    return this
  }

  /** 追加变更审计记录 */
  changelog(entry: ChangelogEntry): this {
    if (!this._def.changelog) {
      this._def.changelog = []
    }
    this._def.changelog.push(entry)
    return this
  }

  /**
   * 合并另一个 SkillBuilder 的配置（用于组合模式）
   *
   * 数据驱动设计：使用字段声明表替代过程式 if-else 链。
   * 规则：不会覆盖已有明确设置的值（空值/默认值才继承）。
   */
  merge(other: SkillBuilder): this {
    const o = other._def

    type MergeRule = [keyof typeof this._def, () => boolean, () => unknown]

    const mergeRules: MergeRule[] = [
      ['description', () => !this._def.description, () => o.description],
      ['version', () => !this._def.version, () => o.version],
      ['deprecatedInfo', () => !this._def.deprecatedInfo, () => o.deprecatedInfo],
      ['when', () => !this._def.when, () => o.when],
      ['loadHint', () => !this._def.loadHint, () => o.loadHint],
      ['externalPath', () => !this._def.externalPath, () => o.externalPath],
      ['triggers', () => this._def.triggers.length === 0, () => o.triggers],
      ['applicableTasks', () => this._def.applicableTasks.length === 0, () => o.applicableTasks],
      ['dependencies', () => this._def.dependencies.length === 0, () => o.dependencies],
      ['antiPatterns', () => !this._def.antiPatterns, () => o.antiPatterns],
      ['examples', () => !this._def.examples, () => o.examples],
      ['globs', () => !this._def.globs?.length, () => o.globs],
      ['tags', () => !this._def.tags?.length, () => o.tags],
      ['parentSkills', () => !this._def.parentSkills?.length, () => o.parentSkills],
      ['inputs', () => !this._def.inputs?.length, () => o.inputs],
      ['outputs', () => !this._def.outputs?.length, () => o.outputs],
      ['changelog', () => !this._def.changelog?.length, () => o.changelog],
    ]

    for (const [key, guard, getValue] of mergeRules) {
      if (guard()) {
        (this._def as Record<string, unknown>)[key as string] = getValue()
      }
    }

    // 特殊规则：非标准空/默认判断
    if (!this._prioritySet && other._prioritySet)
      this._def.priority = o.priority
    if (o.invocation !== SkillInvocation.BOTH)
      this._def.invocation = o.invocation
    if (this._def.lifecycle === SkillLifecycle.ACTIVE && o.lifecycle !== SkillLifecycle.ACTIVE)
      this._def.lifecycle = o.lifecycle

    return this
  }

  /** 构建最终的 SkillDefinition（终结方法） */
  build(options?: BuildOptions): SkillDefinition {
    this._validate(options)
    return this._assemble()
  }

  /** 验证内部状态完整性 */
  private _validate(options?: BuildOptions): void {
    const strict = options?.strict ?? false
    if (!this._def.description) {
      throw new Error(`Skill "${this._def.id}" 缺少 description`)
    }
    const logOrThrow = (msg: string) => {
      if (strict) {
        throw new Error(`[skills:builder] ❌ ${msg}`)
      }
      console.warn(`[skills:builder] ⚠️ ${msg}`)
    }
    if (!this._def.antiPatterns?.length) {
      logOrThrow(`Skill "${this._def.id}" 未设置反模式（.anti()），建议添加至少 1 条反模式`)
    }
    if (!this._def.examples?.length) {
      logOrThrow(`Skill "${this._def.id}" 未设置示例（.eg()），建议添加至少 1 个输入/输出示例`)
    }
    if (!this._def.version) {
      logOrThrow(`Skill "${this._def.id}" 未设置版本号（.ver()），建议使用 .ver("1.0.0")`)
    }
    if (!this._def.triggers.length) {
      logOrThrow(`Skill "${this._def.id}" 未设置触发词（.on()），调度器无法按关键词自动匹配此技能`)
    }
    if (!this._def.applicableTasks.length) {
      logOrThrow(`Skill "${this._def.id}" 未设置适用任务类型（.forTask()），调度器无法按任务类型自动匹配此技能`)
    }
    if (!this._def.changelog?.length) {
      if (strict) {
        console.warn(`[skills:builder] ⚠️ Skill "${this._def.id}" 未设置变更记录（.changelog()），建议记录重大变更历史`)
      }
    }
  }

  /** 将内部状态组装为 SkillDefinition */
  private _assemble(): SkillDefinition {
    const result: SkillDefinition = {
      id: this._def.id,
      name: this._def.name,
      category: this._def.category,
      phase: this._def.phase,
      description: this._def.description,
      triggers: this._def.triggers,
      applicableTasks: this._def.applicableTasks,
      dependencies: this._def.dependencies,
      priority: this._def.priority,
      version: this._def.version || '1.0.0',
    }
    if (this._def.loadHint)
      result.loadHint = this._def.loadHint
    if (this._def.externalPath)
      result.externalPath = this._def.externalPath
    if (this._def.sections)
      result.sections = this._def.sections
    if (this._def.ruleReference)
      result.ruleReference = this._def.ruleReference
    if (this._def.invocation !== SkillInvocation.BOTH)
      result.invocation = this._def.invocation
    if (this._def.antiPatterns?.length)
      result.antiPatterns = this._def.antiPatterns
    if (this._def.examples?.length)
      result.examples = this._def.examples
    if (this._def.deprecatedInfo)
      result.deprecated = this._def.deprecatedInfo
    if (this._def.lifecycle !== SkillLifecycle.ACTIVE)
      result.lifecycle = this._def.lifecycle
    if (this._def.when) {
      const w = this._def.when
      result.when = Array.isArray(w) ? (w.length === 1 ? w[0] : w) : w
    }
    if (this._def.globs?.length)
      result.globs = this._def.globs
    if (this._def.tags?.length)
      result.tags = this._def.tags
    if (this._def.parentSkills?.length)
      result.parentSkills = this._def.parentSkills
    if (this._def.inputs?.length)
      result.inputs = this._def.inputs
    if (this._def.outputs?.length)
      result.outputs = this._def.outputs
    if (this._def.changelog?.length)
      result.changelog = this._def.changelog
    return result
  }
}
