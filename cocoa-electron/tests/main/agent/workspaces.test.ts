import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentHost } from '../../../src/main/agent/answer'
import { serve } from '../../../src/main/agent/serve'
import type { AgentServer } from '../../../src/main/agent/serve'
import { ask, deps, host, request, world } from '../../support/agent'

const open: { server: AgentServer; dir: string }[] = []

afterEach(async () => {
  for (const { server, dir } of open.splice(0)) {
    await server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

async function serving(over: Partial<AgentHost>): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cocoa-ws-'))
  const file = path.join(dir, 'cocoa.sock')
  open.push({ server: await serve(file, { ...host(deps()), ...over }), dir })
  return file
}

describe('opening a directory', () => {
  it('answers 201 with what the window lists', async () => {
    const { status, json } = await ask('POST', '/workspaces', '{"path": "/exp"}')
    expect(status).toBe(201)
    expect(json).toEqual({
      directory: '/exp',
      already: false,
      jobs: ['solver-gpu'],
      campaigns: ['nightly']
    })
  })

  it('answers 200 with the workspace that already holds the directory', async () => {
    const file = await serving({
      open: () => ({ ok: true, directory: '/exp', already: true, world: world() })
    })
    const answer = await request(file, 'POST', '/workspaces', '{"path": "/exp/jobs"}')
    expect(answer.status).toBe(200)
    expect(JSON.parse(answer.text)).toMatchObject({ directory: '/exp', already: true })
  })

  it('refuses a missing, relative or unparseable path before the workbench is asked', async () => {
    let asked = false
    const file = await serving({
      open: () => {
        asked = true
        return { ok: false, message: 'unused' }
      }
    })
    for (const body of ['', '{}', '{"path": 3}', '{"path": "jobs/solver"}', '{oops']) {
      expect((await request(file, 'POST', '/workspaces', body)).status).toBe(400)
    }
    expect(asked).toBe(false)
  })

  it("passes the workbench's refusal through as a 400", async () => {
    const file = await serving({ open: () => ({ ok: false, message: 'Close that window first.' }) })
    const answer = await request(file, 'POST', '/workspaces', '{"path": "/"}')
    expect(answer.status).toBe(400)
    expect(JSON.parse(answer.text)).toEqual({ error: 'Close that window first.' })
  })

  it('lists the open directories', async () => {
    const { status, json } = await ask('GET', '/workspaces')
    expect(status).toBe(200)
    expect(json).toEqual([{ directory: '/exp' }])
  })
})

describe('the workspace a request is for', () => {
  it('is looked up by the decoded X-Cocoa-Directory header', async () => {
    const asked: (string | null)[] = []
    const file = await serving({
      locate: (directory) => {
        asked.push(directory.or_null())
        return { ok: true, deps: deps() }
      }
    })
    await request(file, 'GET', '/jobs', undefined, { 'X-Cocoa-Directory': '%2Fexp%2F%E5%AE%9E' })
    await request(file, 'GET', '/jobs')
    expect(asked).toEqual(['/exp/实', null])

    const garbled = { 'X-Cocoa-Directory': '%E5%' }
    expect((await request(file, 'GET', '/jobs', undefined, garbled)).status).toBe(400)
  })

  it('is a 409 with the reason when there is none', async () => {
    const file = await serving({ locate: () => ({ ok: false, message: 'Open: /a, /b.' }) })
    for (const [method, route] of [
      ['GET', '/jobs'],
      ['GET', '/campaigns/nightly'],
      ['POST', '/experiments/solver-gpu/runs']
    ]) {
      const answer = await request(file, method, route)
      expect(answer.status).toBe(409)
      expect(JSON.parse(answer.text)).toEqual({ error: 'Open: /a, /b.' })
    }
    expect((await request(file, 'GET', '/help')).status).toBe(200)
  })
})
