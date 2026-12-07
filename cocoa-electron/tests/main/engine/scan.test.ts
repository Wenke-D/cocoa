import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { experiment_folders } from '../../../src/main/engine/scan'
import { throws } from '../../support/failure'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** A workspace with a `cocoa.toml` in each of `folders`. */
function workspace(...folders: string[]): string {
  const root = temp_dir()
  for (const folder of folders) {
    fs.mkdirSync(path.join(root, folder), { recursive: true })
    fs.writeFileSync(path.join(root, folder, 'cocoa.toml'), '')
  }
  return root
}

function found(root: string): string[] {
  return experiment_folders(root).map((folder) => path.relative(root, folder))
}

describe('experiment_folders', () => {
  it('looks two levels below the directory, and no further', () => {
    expect(found(workspace('solver', 'group/b', 'group/a', 'one/two/three'))).toEqual([
      'group/a',
      'group/b',
      'solver'
    ])
  })

  it('does not look below an experiment, the directory itself included', () => {
    expect(found(workspace('solver', 'solver/inner'))).toEqual(['solver'])
    expect(found(workspace('.', 'solver'))).toEqual([''])
  })

  it('skips hidden directories, node_modules and symbolic links', () => {
    const root = workspace('.git/x', 'node_modules/x', 'real')
    fs.symlinkSync(path.join(root, 'real'), path.join(root, 'linked'))
    expect(found(root)).toEqual(['real'])
  })

  it('throws for a directory that cannot be read', () => {
    expect(throws(() => experiment_folders(path.join(temp_dir(), 'nowhere')))).toContain('nowhere')
  })
})
