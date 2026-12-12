// Saving a copy of a run's report somewhere of the person's choosing, out of
// cocoa's reach, so a later regenerate or delete leaves the copy as it was.
// A report is self-contained (convention §11.1), so its files are all a copy
// holds: no attachments, no postprocess data.

import fs from 'node:fs'
import path from 'node:path'
import { EngineError } from './errors'
import { extension_of, report_on_disk, report_path } from './report_paths'

/**
 * Copies run `run_id`'s report from `folder` to `destination`, a path the
 * person named: `<destination>.txt`, `<destination>.html`, or both, as the
 * run has them. A `.txt` or `.html` the person typed is taken as the name's
 * end, not doubled. Returns the files written. Refuses a run with no report,
 * and a file that already exists: a save never writes over something that
 * was there.
 */
export function copy_report(folder: string, run_id: number, destination: string): string[] {
  if (!report_on_disk(folder, run_id)) {
    throw EngineError.validation(`run ${run_id} has no report to save`)
  }
  const name = destination.replace(/\.(txt|html)$/i, '')
  const copies = (['PlainText', 'Html'] as const)
    .map((format) => ({
      source: report_path(folder, run_id, format),
      target: `${name}.${extension_of(format)}`
    }))
    .filter((copy) => fs.existsSync(copy.source))
  const taken = copies.find((copy) => fs.existsSync(copy.target))
  if (taken !== undefined) {
    throw EngineError.validation(`${taken.target} already exists; save the report under a new name`)
  }
  try {
    fs.mkdirSync(path.dirname(name), { recursive: true })
    for (const copy of copies) {
      fs.copyFileSync(copy.source, copy.target)
    }
  } catch (cause) {
    throw EngineError.io(name, cause)
  }
  return copies.map((copy) => copy.target)
}
