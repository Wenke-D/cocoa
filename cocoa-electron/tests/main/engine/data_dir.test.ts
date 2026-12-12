import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  data_arg,
  data_available,
  data_count,
  data_dir,
  discard_staging,
  install_staging,
  prepare_staging,
  staging_count
} from '../../../src/main/engine/data_dir'
import type { RunRecord } from '../../../src/main/engine/record'
import { exists, read_text } from '../../support/files'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

const RUN = path.join('runs', '7')

/** Writes `contents` at `parts` under the run's directory, making the directories on the way. */
function put(dir: string, parts: string[], contents: string): void {
  const file = path.join(dir, RUN, ...parts)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents)
}

function record(postprocess?: RunRecord['postprocess']): RunRecord {
  return { run_id: 7, ...(postprocess !== undefined ? { postprocess } : {}) } as RunRecord
}

/** The staging directories the run has, by name. */
function stagings(dir: string): string[] {
  return fs.readdirSync(path.join(dir, RUN)).filter((entry) => entry.startsWith('data.new'))
}

describe('a run’s data directory', () => {
  it('is in the run’s directory, with each attempt’s staging beside it', () => {
    const dir = temp_dir()
    expect(data_arg(7)).toBe(path.join(RUN, 'data'))
    expect(data_dir(dir, 7)).toBe(path.join(dir, RUN, 'data'))
    expect(data_count(dir, 7)).toBe(0)

    const staging = prepare_staging(dir, 7)
    expect(path.dirname(staging)).toBe(RUN)
    expect(path.basename(staging)).toMatch(/^data\.new\..+/)
    expect(fs.statSync(path.join(dir, staging)).isDirectory()).toBe(true)
    expect(staging_count(dir, staging)).toBe(0)
  })

  it('takes a staging whole, in place of the data it had', () => {
    const dir = temp_dir()
    const first = prepare_staging(dir, 7)
    fs.writeFileSync(path.join(dir, first, 'first.csv'), '1')
    expect(staging_count(dir, first)).toBe(1)
    expect(data_count(dir, 7)).toBe(0)
    install_staging(dir, 7, first)
    expect(read_text(dir, RUN, 'data', 'first.csv')).toBe('1')

    const second = prepare_staging(dir, 7)
    fs.writeFileSync(path.join(dir, second, 'second.csv'), '2')
    fs.mkdirSync(path.join(dir, second, 'nested'))
    fs.writeFileSync(path.join(dir, second, 'nested', 'third.csv'), '3')
    install_staging(dir, 7, second)
    expect(fs.readdirSync(data_dir(dir, 7)).sort()).toEqual(['nested', 'second.csv'])
    expect(data_count(dir, 7)).toBe(2)
    expect(stagings(dir)).toEqual([])
    expect(exists(dir, RUN, 'data.old')).toBe(false)
  })

  it('keeps the data when a staging is discarded', () => {
    const dir = temp_dir()
    put(dir, ['data', 'kept.csv'], 'kept')
    const staging = prepare_staging(dir, 7)
    fs.writeFileSync(path.join(dir, staging, 'partial.csv'), 'partial')
    discard_staging(dir, staging)
    expect(stagings(dir)).toEqual([])
    expect(read_text(dir, RUN, 'data', 'kept.csv')).toBe('kept')
  })

  // A script an attempt left alive still holds that attempt's directory, so
  // the next attempt must not be handed the same one.
  it('gives every attempt a staging of its own, and removes the ones before it', () => {
    const dir = temp_dir()
    put(dir, ['data', 'kept.csv'], 'kept')
    put(dir, ['data.new', 'from-an-older-cocoa.csv'], 'old')
    const killed = prepare_staging(dir, 7)
    fs.writeFileSync(path.join(dir, killed, 'left-behind.csv'), 'killed')

    const next = prepare_staging(dir, 7)
    expect(next).not.toBe(killed)
    expect(stagings(dir)).toEqual([path.basename(next)])
    expect(staging_count(dir, next)).toBe(0)

    // The script that was left alive writes on, into its own directory.
    fs.mkdirSync(path.join(dir, killed), { recursive: true })
    fs.writeFileSync(path.join(dir, killed, 'late.csv'), 'late')
    fs.writeFileSync(path.join(dir, next, 'new.csv'), 'new')
    install_staging(dir, 7, next)
    expect(fs.readdirSync(data_dir(dir, 7))).toEqual(['new.csv'])
  })

  it('repairs a swap a crash cut in half', () => {
    // Stopped between the two renames: the data set aside, nothing in their place.
    const between = temp_dir()
    put(between, ['data.old', 'kept.csv'], 'kept')
    put(between, ['data.new.abc', 'new.csv'], 'new')
    const staging = prepare_staging(between, 7)
    expect(read_text(between, RUN, 'data', 'kept.csv')).toBe('kept')
    expect(exists(between, RUN, 'data.old')).toBe(false)
    expect(stagings(between)).toEqual([path.basename(staging)])
    expect(staging_count(between, staging)).toBe(0)

    // Stopped after both: the new data in place, the old not yet removed.
    const after = temp_dir()
    put(after, ['data', 'new.csv'], 'new')
    put(after, ['data.old', 'kept.csv'], 'kept')
    prepare_staging(after, 7)
    expect(fs.readdirSync(data_dir(after, 7))).toEqual(['new.csv'])
    expect(exists(after, RUN, 'data.old')).toBe(false)
  })

  it('is available once a postprocess succeeded, for as long as it is on disk', () => {
    const dir = temp_dir()
    put(dir, ['data', 'x'], 'x')
    expect(data_available(dir, record())).toBe(false)
    expect(data_available(dir, record({ at: 't', error: 'broke' }))).toBe(false)
    expect(data_available(dir, record({ at: 't', data_at: 't' }))).toBe(true)
    // A later attempt that failed takes nothing away.
    expect(data_available(dir, record({ at: 'u', error: 'broke', data_at: 't' }))).toBe(true)

    fs.rmSync(data_dir(dir, 7), { recursive: true })
    expect(data_available(dir, record({ at: 't', data_at: 't' }))).toBe(false)
  })
})
