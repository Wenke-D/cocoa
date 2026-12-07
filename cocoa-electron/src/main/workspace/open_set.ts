// The open workspaces: which directories may open beside them (convention
// §5.3), and which of them a request is for (§43.4).

import path from 'node:path'
import type { Maybe } from '@shared/maybe'

/** Where a directory stands among the open workspaces. */
export type Placement<W> = { kind: 'free' } | { kind: 'open' | 'inside' | 'contains'; workspace: W }

export type Located<W> = { ok: true; workspace: W } | { ok: false; message: string }

/** Whether `directory` is `root` or below it; both canonical. */
function within(directory: string, root: string): boolean {
  const relative = path.relative(root, directory)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`)
}

export class OpenSet<W extends { root: string }> {
  private readonly open = new Set<W>()

  add(workspace: W): void {
    this.open.add(workspace)
  }

  delete(workspace: W): void {
    this.open.delete(workspace)
  }

  all(): W[] {
    return [...this.open]
  }

  place(directory: string): Placement<W> {
    for (const workspace of this.open) {
      if (workspace.root === directory) {
        return { kind: 'open', workspace }
      }
      if (within(directory, workspace.root)) {
        return { kind: 'inside', workspace }
      }
      if (within(workspace.root, directory)) {
        return { kind: 'contains', workspace }
      }
    }
    return { kind: 'free' }
  }

  /** The workspace a request made from `directory` is for, or why there is none. */
  locate(directory: Maybe<string>): Located<W> {
    const all = this.all()
    if (all.length === 0) {
      return {
        ok: false,
        message:
          'cocoa has no folder open. Open the one that holds the experiments: cocoa_open, or ' +
          'POST /workspaces {"path": "/absolute/directory"}.'
      }
    }
    const from = directory.or_null()
    const around = from === null ? [] : all.filter(({ root }) => within(from, root))
    const below = from === null ? all : all.filter(({ root }) => within(root, from))
    const candidates = around.length > 0 ? around : below
    if (candidates.length === 1) {
      return { ok: true, workspace: candidates[0] }
    }
    const listing = (candidates.length > 1 ? candidates : all).map(({ root }) => root).join(', ')
    return {
      ok: false,
      message:
        (candidates.length > 1
          ? `Several cocoa windows could be meant: ${listing}. `
          : `No cocoa window is open on ${from}. Open: ${listing}. `) +
        'Name the folder to work in: cocoa_open with its path, or the X-Cocoa-Directory ' +
        'header. POST /workspaces {"path": "/absolute/directory"} opens another.'
    }
  }
}
