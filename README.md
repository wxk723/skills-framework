# @wxk723/skills-framework

基于 Matt Pocock Skills 三源模型的通用技能调度框架，为 AI 编程助手提供结构化技能管理系统。

## 特性

- **工厂模式** — 所有核心模块使用 `create*()` 工厂函数，项目注入专属配置
- **开放类型** — `SkillCategory` 和 `TaskTrigger` 为开放 `string` 类型，不硬编码枚举值
- **异步匹配引擎** — `dispatchSkills()` 为 async，支持 `minimatch` glob 异步加载
- **三源模型** — 编辑源（definitions/）→ 注册表（registry.ts）→ 输出产物（AGENTS.md + skills/*/SKILL.md）
- **声明式配置** — `defineConfig()` 统一管理分类标签、任务映射、工作流等
- **跨 Agent 可移植** — 生成的 SKILL.md 符合 Matt Pocock / Anthropic 标准格式，可被 Claude Code、Cursor 等直接识别

## 安装

```bash
pnpm add @wxk723/skills-framework minimatch
```

## 快速开始

```ts
import {
  defineConfig,
  createRegistry,
  createDispatcher,
  createTracker,
  createSyncEngine
} from '@wxk723/skills-framework'
import { SkillPhase } from '@wxk723/skills-framework'

// 1. 定义项目配置
const config = defineConfig({
  projectRoot: __dirname,
  categoryLabels: {
    engineering: '工程纪律',
    business: '业务领域',
    requirements: '需求分析',
    'ui-design': 'UI/设计',
    project: '项目专用',
  },
  taskLabels: {
    'create-page': '创建页面',
    'modify-page': '修改页面',
    'bug-fix': 'Bug 修复',
    'new-feature': '新功能开发',
  },
  keywordTaskMap: [
    { keywords: ['创建页面', '新增页面'], task: 'create-page' },
    { keywords: ['修改页面', '编辑页面'], task: 'modify-page' },
    { keywords: ['bug', '修复', 'fix'], task: 'bug-fix' },
    { keywords: ['新功能', 'feature'], task: 'new-feature' },
  ],
  output: {
    agentsMdPath: 'AGENTS.md',
    skillsOutputDir: 'skills',
    defsDir: 'src/skills/definitions',
    contextMdPath: 'CONTEXT.md',
  },
})

// 2. 定义技能
import { defineSkill } from '@wxk723/skills-framework'
import { SkillPhase, SkillInvocation } from '@wxk723/skills-framework'

const mySkill = defineSkill()
  .id('my-coding-standard')
  .name('编码规范')
  .category('engineering')
  .phase(SkillPhase.DURING_TASK)
  .description('确保代码符合项目编码规范')
  .triggers(['编码规范', 'code style', 'eslint'])
  .applicableTasks(['create-page', 'modify-page', 'new-feature'])
  .priority(90)
  .sections([{
    title: '命名规范',
    content: '使用 has/hasOwn 替代 in 操作符...',
  }])
  .antiPatterns(['使用 any 类型', '忽略 lint 错误'])
  .examples([{
    input: '写一个用户列表组件',
    output: '组件使用 PascalCase 命名，props 使用 camelCase...',
  }])
  .invocation(SkillInvocation.BOTH)
  .version('1.0.0')
  .build()

// 3. 创建注册表
const registry = createRegistry([mySkill], config)

// 4. 创建调度器
const dispatcher = createDispatcher(registry, config)

// 5. 调度技能
const result = await dispatcher.dispatchSkills('创建商品详情页面')
console.log(result.reasoning)
console.log(result.skills.map(s => s.name))

// 6. 追踪使用情况
const tracker = createTracker(registry, config)
tracker.recordDispatch('创建页面', 'create-page', result.skills)
const stats = tracker.getUsageOverview()

// 7. 同步输出产物
const syncEngine = createSyncEngine(registry, config)
syncEngine.registry = registry
syncEngine.syncAll() // 生成 AGENTS.md + skills/*/SKILL.md + skills/README.md
```

## API 概览

### 核心工厂

| 函数 | 返回 | 说明 |
|------|------|------|
| `defineConfig(opts)` | `FrameworkConfig` | 定义项目配置 |
| `defineSkill()` | `SkillBuilder` | 链式构建技能定义 |
| `createRegistry(skills, config)` | `RegistryAPI` | 创建注册表（查询/冲突检测） |
| `createDispatcher(registry, config)` | `DispatcherAPI` | 创建调度器（async dispatchSkills） |
| `createTracker(registry, config)` | `TrackerAPI` | 创建追踪器（使用统计） |
| `createSyncEngine(registry, config)` | `SyncEngineAPI` | 创建同步引擎（输出产物） |

### 管线工具

| 函数 | 说明 |
|------|------|
| `topologicalSort(skills)` | 按依赖关系拓扑排序 |
| `detectCycles(skills)` | 检测循环依赖 |
| `validatePipelineIO(pipeline)` | 验证管线 IO 契约 |

### 匹配引擎

| 函数 | 说明 |
|------|------|
| `evaluateConditionalSkill(skill, desc, paths)` | 评估技能的条件加载（async） |
| `evaluateWhenCondition(skill, desc)` | 评估 when 条件 |
| `matchGlobs(patterns, paths)` | Glob 模式匹配（async） |

### 生成器

| 函数 | 说明 |
|------|------|
| `generateSkillMd(skill, dir, opts?)` | 生成单个 SKILL.md 内容 |
| `generateSkillGuide(registry, threshold, labels)` | 生成技能调用指南 |
| `validateSkillMd(skill, path, maxLines)` | 校验单个 SKILL.md |
| `validateAllSkillMds(skills, dir, maxLines)` | 批量校验 SKILL.md |

### 工作流

| 函数 | 说明 |
|------|------|
| `buildWorkflowHint(taskType, map)` | 构建工作流提示 |
| `buildGateInfo(pipeline, config, phases, labels)` | 构建门控信息 |
| `checkHardDependencies(skills, ids, allDefs)` | 检查硬依赖 |
| `buildWhenGlobsHint(skills)` | 构建 when/globs 条件提示 |
| `buildInheritanceHint(skills)` | 构建继承链提示 |

## 配置选项

`SkillsFrameworkOptions` 完整字段：

```ts
interface SkillsFrameworkOptions {
  projectRoot: string                           // 项目根目录绝对路径
  categoryLabels: Record<string, string>        // 分类 → 显示标签映射
  phaseLabels?: Partial<Record<SkillPhase, string>>  // 阶段 → 显示标签
  taskLabels: Record<string, string>            // 任务类型 → 显示标签映射
  keywordTaskMap: Array<{ keywords: string[], task: string }>  // 关键词 → 任务映射
  standardPipeline?: SkillPhase[]               // 标准管线阶段顺序
  pipelineGateConfig?: Partial<Record<SkillPhase, boolean>>  // 门控配置
  coreSkillPrioThreshold?: number               // 核心技能优先级阈值（默认 80）
  pdMaxLines?: number                           // PD 最大行数（默认 200）
  output: {
    agentsMdPath: string                        // AGENTS.md 路径（相对 projectRoot）
    contextMdPath?: string                      // CONTEXT.md 路径
    skillsOutputDir: string                     // skills/ 输出目录
    defsDir?: string                            // definitions/ 目录
  }
  workflowMap?: Partial<Record<string, WorkflowTemplate>>  // 工作流映射
  tracker?: TrackerConfig                       // 追踪器配置
  pipelineMiddleware?: Array<...>               // 管线中间件
  injectModelSkills?: (reg: SkillDefinition[]) => SkillDefinition[]  // 自定义 MODEL 注入
}
```

## 技能定义格式

```ts
interface SkillDefinition {
  id: string                  // 唯一标识
  name: string                // 显示名称
  category: string            // 分类（开放 string）
  phase: SkillPhase           // PRE_TASK | DURING_TASK | POST_TASK
  description: string         // 功能描述
  triggers: string[]          // 触发关键词
  applicableTasks: string[]   // 适用任务类型
  dependencies: string[]      // 技能依赖（skillId[]）
  priority: number            // 优先级（0-100）
  version: string             // 语义化版本
  // 可选字段
  sections?: SkillSection[]   // 内联规则章节
  ruleReference?: string      // 外部规则文件路径
  antiPatterns?: string[]     // 反模式
  examples?: SkillExample[]   // 示例
  invocation?: SkillInvocation // USER | MODEL | BOTH
  lifecycle?: SkillLifecycle   // ACTIVE | EXPERIMENTAL | DEPRECATED
  when?: string | string[]    // 条件加载规则
  globs?: string[]            // 文件匹配模式
  tags?: string[]             // 多维标签
  inputs?: SkillIO[]          // 结构化输入契约
  outputs?: SkillIO[]         // 结构化输出契约
  parentSkills?: string[]     // 继承关系
  deprecated?: DeprecationInfo // 弃用信息
  changelog?: ChangelogEntry[] // 变更记录
  loadHint?: string           // AI 加载提示
  externalPath?: string       // 外部技能路径
}
```

## 输出产物

运行 `syncEngine.syncAll()` 后生成：

```
{projectRoot}/
├── AGENTS.md                    # 技能调用指南（自动注入技能同步段落）
└── skills/
    ├── README.md                # 外部 Agent 发现索引入口
    └── {category}/
        └── {skill-id}/
            └── SKILL.md         # Matt Pocock 标准跨 Agent 可移植格式
```

## License

MIT
