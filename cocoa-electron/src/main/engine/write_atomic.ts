import fs from 'node:fs'
import path from 'node:path'
import { EngineError } from './errors'

/** Writes a file atomically: temp file, fsync, then rename (convention §12). */
export function write_atomic(file_path: string, contents: string): void {
  const parent = path.dirname(file_path)
  try {
    fs.mkdirSync(parent, { recursive: true })
    const tmp = path.join(parent, `.${path.basename(file_path)}.tmp.${process.pid}`)
    fs.writeFileSync(tmp, contents)
    const fd = fs.openSync(tmp, 'r')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fs.renameSync(tmp, file_path)
  } catch (cause) {
    throw EngineError.io(file_path, cause)
  }
}
