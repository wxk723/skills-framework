#!/usr/bin/env node
/**
 * @wxk723/skills-framework CLI
 *
 * 统一命令行入口，支持子命令模式。
 * 通过 jiti 动态加载项目根目录的 skills.config.ts。
 *
 * 用法:
 *   skills sync                     — 全量同步 AGENTS.md + SKILL.md
 *   skills health                   — 技能健康检查
 *   skills record "任务描述"         — 记录任务到当前会话
 *   skills record --new-session "..." — 新会话 + 记录
 *   skills report                   — 当前会话统计
 *   skills report --all             — 全部会话汇总
 *   skills session-id               — 查看当前会话 ID
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const _require = createRequire(import.meta.url)
const __filename = fileURLToPath(import.meta.url)

// ── 辅助 ──────────────────────────────────────────────────

/** 向上查找项目根目录（包含 skills.config.ts 或 package.json） */
const findProjectRoot = (cwd: string): string => {
  let dir = cwd
  const root = resolve('/')
  while (dir !== root) {
    if (existsSync(resolve(dir, 'skills.config.ts')) || existsSync(resolve(dir, 'package.json'))) {
      return dir
    }
    dir = resolve(dir, '..')
  }
  return cwd
}

/** 动态加载项目 skills.config.ts */
const loadConfig = () => {
  const root = findProjectRoot(process.cwd())
  const configPath = resolve(root, 'skills.config.ts')

  if (!existsSync(configPath)) {
    console.error(`[skills] 未找到 skills.config.ts（搜索路径: ${root}）`)
    console.error('[skills] 请在项目根目录创建 skills.config.ts')
    process.exit(1)
  }

  try {
    // 使用 jiti 动态加载 TypeScript 配置文件
    const jiti = _require('jiti')(__filename, { interopDefault: true })
    return jiti(configPath)
  } catch (err: unknown) {
    console.error(`[skills] 加载 skills.config.ts 失败:`, err instanceof Error ? err.message : err)
    process.exit(1)
  }
}

// ── CLI ───────────────────────────────────────────────────

const args = process.argv.slice(2)
const cmd = args[0]

const printUsage = () => {
  console.log(`
@wxk723/skills-framework CLI

用法:
  skills sync                     全量同步 AGENTS.md + SKILL.md
  skills health                   技能健康检查
  skills record <描述>            记录任务到当前会话
  skills record --new-session <描述>  新会话 + 记录
  skills report                   当前会话统计报告
  skills report --all             全部会话汇总
  skills session-id               查看当前会话 ID
`)
}

const main = () => {
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) {
    printUsage()
    process.exit(0)
  }

  // sync 命令
  if (cmd === 'sync') {
    const mod = loadConfig()
    if (!mod.syncEngine) {
      console.error('[skills] skills.config.ts 未导出 syncEngine')
      process.exit(1)
    }
    mod.syncEngine.syncAll()
    console.log('[skills] 全量同步完成！')
    process.exit(0)
  }

  // health 命令
  if (cmd === 'health') {
    const mod = loadConfig()
    if (!mod.healthChecker) {
      console.error('[skills] skills.config.ts 未导出 healthChecker')
      process.exit(1)
    }
    const { collectIssues, buildStatusRows, printReport } = mod.healthChecker
    const issues = collectIssues()
    const statusBySkill = buildStatusRows()
    printReport(issues, statusBySkill)
    process.exit(issues.some((i: { severity: string }) => i.severity === 'error') ? 1 : 0)
  }

  // record 命令
  if (cmd === 'record') {
    const mod = loadConfig()
    if (!mod.sessionTracker) {
      console.error('[skills] skills.config.ts 未导出 sessionTracker')
      process.exit(1)
    }
    const recordArgs = args.slice(1)
    const forceNew = recordArgs.includes('--new-session')
    const description = recordArgs.filter((a: string) => !a.startsWith('--')).join(' ')
    if (description) {
      mod.sessionTracker.record(description, forceNew)
    } else {
      console.log('用法: skills record "任务描述" [--new-session]')
    }
    process.exit(0)
  }

  // report 命令
  if (cmd === 'report') {
    const mod = loadConfig()
    if (!mod.sessionTracker) {
      console.error('[skills] skills.config.ts 未导出 sessionTracker')
      process.exit(1)
    }
    const allSessions = args.includes('--all') || args.includes('-a')
    mod.sessionTracker.report(allSessions)
    process.exit(0)
  }

  // session-id 命令
  if (cmd === 'session-id') {
    const mod = loadConfig()
    if (!mod.sessionTracker) {
      console.error('[skills] skills.config.ts 未导出 sessionTracker')
      process.exit(1)
    }
    const sid = mod.sessionTracker.getCurrentSessionId()
    console.log(sid ?? '(无当前会话)')
    process.exit(0)
  }

  console.error(`[skills] 未知命令: ${cmd}`)
  printUsage()
  process.exit(1)
}

main()
