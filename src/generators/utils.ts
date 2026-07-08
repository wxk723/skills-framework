/**
 * 技能管理中心 — 共享工具函数
 *
 * 提取在多个模块中重复使用的通用工具函数，
 * 遵循 Matt Pocock DRY 原则：一处定义，多处复用。
 */

import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/**
 * 从 startDir 向上查找包含 package.json 的项目根目录
 *
 * 被 sync-engine、health 等模块共用，消除重复定义。
 *
 * @param startDir 起始搜索目录（通常为当前模块所在目录）
 * @returns 项目根目录绝对路径
 * @throws 找不到 package.json 时抛出错误
 */
export const findProjectRoot = (startDir: string): string => {
  let dir = startDir
  while (true) {
    if (existsSync(resolve(dir, 'package.json')))
      return dir
    const parent = dirname(dir)
    if (parent === dir)
      throw new Error('找不到项目根目录（未找到 package.json）')
    dir = parent
  }
}

/**
 * 检查 Markdown 内容是否有未闭合的代码块（截断信号）
 *
 * 被 sync-engine（AGENTS.md 校验）和 skill-md-validator（SKILL.md 校验）共用。
 * Matt Pocock DRY 原则：截断检测逻辑只有一处定义。
 *
 * @param content Markdown 文本内容
 * @returns 是否有未闭合的代码块（``` 出现次数为奇数）
 */
export const hasUnclosedCodeBlocks = (content: string): boolean => {
  return ((content.match(/```/g) ?? []).length % 2 !== 0)
}
