// A run's postprocess data (convention §7.9): `runs/<run_id>/data/`, what the
// job's `[postprocess]` script produced for the report and for whoever reads
// the results after it. The data cost a postprocess to get, so a new attempt
// never writes into them: the script fills a staging directory beside them,
// one of its own for each attempt, and only a successful attempt's staging
// takes their place.

import fs from 'node:fs'
import path from 'node:path'
import { EngineError } from './errors'
import type { JobManifest } from './manifest'
import type { RunRecord } from './record'

/** The data directory relative to the job folder: the `--data-dir` a report gets. */
export function data_arg(run_id: number | string): string {
  return path.join('runs', String(run_id), 'data')
}

/** The data directory of a run in `folder`, absolute. */
export function data_dir(folder: string, run_id: number | string): string {
  return path.join(folder, data_arg(run_id))
}

/** What the name of every staging directory starts with, beside the data. */
const STAGING_PREFIX = 'data.new'

/** Where the data being replaced wait while the staging takes their place. */
function retired_dir(folder: string, run_id: number): string {
  return `${data_dir(folder, run_id)}.old`
}

/**
 * The `--data-dir` pair a job's `report`, `mail` and `visualize` get, and
 * nothing for a job with no `[postprocess]`: its scripts were written before
 * the argument existed.
 */
export function data_args(manifest: JobManifest, run_id: number): string[] {
  return manifest.postprocess === null ? [] : ['--data-dir', data_arg(run_id)]
}

/** How many entries the data hold, at the top of the directory; 0 when there are none. */
export function data_count(folder: string, run_id: number | string): number {
  try {
    return fs.readdirSync(data_dir(folder, run_id)).length
  } catch {
    return 0
  }
}

/**
 * Creates the staging directory of one postprocess attempt and returns it
 * relative to the job folder: the `--data-dir` that postprocess gets. Every
 * attempt has its own, so a script an earlier attempt left alive writes
 * where nothing is read from. What earlier attempts left goes first, and so
 * does a swap a crash cut in half: data that were set aside and never
 * replaced are put back.
 */
export function prepare_staging(folder: string, run_id: number): string {
  const data = data_dir(folder, run_id)
  const retired = retired_dir(folder, run_id)
  const run_dir = path.dirname(data)
  try {
    if (fs.existsSync(retired)) {
      if (fs.existsSync(data)) {
        fs.rmSync(retired, { recursive: true, force: true })
      } else {
        fs.renameSync(retired, data)
      }
    }
    fs.mkdirSync(run_dir, { recursive: true })
    for (const entry of fs.readdirSync(run_dir)) {
      if (entry === STAGING_PREFIX || entry.startsWith(`${STAGING_PREFIX}.`)) {
        fs.rmSync(path.join(run_dir, entry), { recursive: true, force: true })
      }
    }
    return path.relative(folder, fs.mkdtempSync(path.join(run_dir, `${STAGING_PREFIX}.`)))
  } catch (cause) {
    throw EngineError.io(run_dir, cause)
  }
}

/** How many entries the postprocess left in `staging`, its directory relative to `folder`. */
export function staging_count(folder: string, staging: string): number {
  try {
    return fs.readdirSync(path.join(folder, staging)).length
  } catch {
    return 0
  }
}

/**
 * Makes `staging`, an attempt's directory relative to `folder`, the run's
 * data. Two renames, so the data are never a mix of two attempts; the ones
 * replaced are removed last.
 */
export function install_staging(folder: string, run_id: number, staging: string): void {
  const data = data_dir(folder, run_id)
  const retired = retired_dir(folder, run_id)
  try {
    fs.rmSync(retired, { recursive: true, force: true })
    if (fs.existsSync(data)) {
      fs.renameSync(data, retired)
    }
    fs.renameSync(path.join(folder, staging), data)
    fs.rmSync(retired, { recursive: true, force: true })
  } catch (cause) {
    throw EngineError.io(data, cause)
  }
}

/** Removes `staging`, the directory a failed postprocess filled. Best effort. */
export function discard_staging(folder: string, staging: string): void {
  try {
    fs.rmSync(path.join(folder, staging), { recursive: true, force: true })
  } catch {
    // The next attempt removes it before it runs.
  }
}

/**
 * Whether the run has data a report can read: a postprocess once succeeded,
 * and what it wrote is still there. A later attempt that failed takes
 * nothing away from them.
 */
export function data_available(folder: string, record: RunRecord): boolean {
  return record.postprocess?.data_at !== undefined && fs.existsSync(data_dir(folder, record.run_id))
}
