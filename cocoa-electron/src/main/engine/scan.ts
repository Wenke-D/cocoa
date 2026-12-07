// Which folders of a workspace are experiments (convention §5.1).

import fs from 'node:fs'
import path from 'node:path'
import { EngineError } from './errors'

/** How many levels below the workspace's directory the scan looks. */
const SCAN_DEPTH = 2

/**
 * Every experiment folder of the workspace at `root`, in path order. Throws
 * when `root` itself cannot be read; a directory below it that cannot be is
 * passed over.
 */
export function experiment_folders(root: string): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
  } catch (cause) {
    throw EngineError.io(root, cause)
  }
  return search(root, entries, SCAN_DEPTH).sort()
}

function search(folder: string, entries: fs.Dirent[], depth: number): string[] {
  if (has_manifest(folder)) {
    return [folder]
  }
  if (depth === 0) {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && !skipped(entry.name))
    .flatMap((entry) => {
      const child = path.join(folder, entry.name)
      return search(child, depth > 1 ? read_entries(child) : [], depth - 1)
    })
}

function has_manifest(folder: string): boolean {
  return fs.existsSync(path.join(folder, 'cocoa.toml'))
}

function skipped(name: string): boolean {
  return name.startsWith('.') || name === 'node_modules'
}

function read_entries(folder: string): fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}
