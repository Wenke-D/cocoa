import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { some } from '../../../src/shared/maybe'
import { Session } from '../../../src/main/shell/session'
import { default_window_state } from '../../../src/main/shell/window_state'
import type { WindowState } from '../../../src/main/shell/window_state'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

const STATE: WindowState = { size: { width: 1000, height: 700 }, position: some({ x: 5, y: 5 }) }

describe('the session', () => {
  it('gives the next launch the directories left open, and every geometry', () => {
    const dir = temp_dir()
    const session = new Session(dir)
    session.opened('/exp/a', default_window_state())
    session.opened('/exp/b', default_window_state())
    session.closed('/exp/a', STATE, false)
    session.closed('/exp/b', default_window_state(), true)

    const next = new Session(dir)
    expect(next.last_open).toEqual(['/exp/b'])
    expect(next.window_of('/exp/a')).toEqual(STATE)
    expect(next.window_of('/exp/c')).toEqual(default_window_state())
  })

  it('starts with nothing when the file is absent or not a session', () => {
    const dir = temp_dir()
    expect(new Session(dir).last_open).toEqual([])
    for (const text of ['{ not json', 'null', '{"open": "x", "windows": 3}']) {
      fs.writeFileSync(path.join(dir, 'session.json'), text)
      const session = new Session(dir)
      expect(session.last_open).toEqual([])
      expect(session.window_of('/exp/a')).toEqual(default_window_state())
    }
  })
})
