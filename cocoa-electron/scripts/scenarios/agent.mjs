// The agent interface (§43), driven the way an agent drives it: HTTP over the
// unix socket, while the window is open. A start asked for here is the same
// start a click makes — same engine, same queue, same screen — and the run
// shows up in the window stamped `agent`.
//
// The last act runs the `cocoa-mcp-server` binary against this socket,
// unchanged, which is the whole point of keeping the paths and shapes. It is
// its own crate (`cocoa-mcp/`) because it speaks only this protocol and so
// drives either implementation; build it with `cargo build` in there.

import http from 'node:http'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const MCP_BIN = path.join(REPO_ROOT, 'cocoa-mcp/target/debug/cocoa-mcp-server')

function call(socket_path, method, route_path, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      // `socketPath` is Node's option name, not ours.
      {
        socketPath: socket_path,
        path: route_path,
        method,
        headers: { 'Content-Type': 'application/json' }
      },
      (response) => {
        let text = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => (text += chunk))
        response.on('end', () => resolve({ status: response.statusCode, text }))
      }
    )
    request.on('error', reject)
    if (body !== undefined) {
      request.write(body)
    }
    request.end()
  })
}

/** Drives the MCP binary over stdio the way an MCP client would. */
async function mcp(socket_path, messages) {
  const child = spawn(MCP_BIN, {
    env: { ...process.env, COCOA_SOCKET_PATH: socket_path },
    stdio: ['pipe', 'pipe', 'inherit']
  })
  const replies = []
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let at = buffer.indexOf('\n')
    while (at >= 0) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (line !== '') {
        replies.push(JSON.parse(line))
      }
      at = buffer.indexOf('\n')
    }
  })
  for (const message of messages) {
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }
  const wanted = messages.filter((message) => message.id !== undefined).length
  const deadline = Date.now() + 10_000
  while (replies.length < wanted && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  child.stdin.end()
  child.kill()
  return replies
}

export async function run({ page, shot, log, wait_text, socket_path }) {
  await wait_text('solver-gpu', 20_000)

  const help = await call(socket_path, 'GET', '/help')
  log('GET /help →', help.status, `${JSON.parse(help.text).endpoints.length} endpoints`)
  if (help.status !== 200) {
    throw new Error('the socket did not answer /help')
  }

  const jobs = await call(socket_path, 'GET', '/jobs')
  const names = JSON.parse(jobs.text).map((job) => job.name)
  log('GET /jobs →', jobs.status, names.join(', '))
  if (!names.includes('solver-gpu')) {
    throw new Error(`/jobs is missing solver-gpu: ${jobs.text}`)
  }

  const detail = await call(socket_path, 'GET', '/jobs/solver-gpu')
  log('GET /jobs/solver-gpu →', detail.status, 'parameters', JSON.parse(detail.text).parameters)

  // A start over the socket, while the window watches.
  for (const target_cluster of [undefined, 'not-offered']) {
    const refused = await call(
      socket_path,
      'POST',
      '/experiments/solver-gpu/runs',
      JSON.stringify({ target_cluster, parameters: { nodes: '8', gpu: '1' } })
    )
    if (refused.status !== 400) {
      throw new Error('Agent accepted a missing or invalid target')
    }
  }
  const started = await call(
    socket_path,
    'POST',
    '/experiments/solver-gpu/runs',
    JSON.stringify({ target_cluster: 'local', parameters: { nodes: '8', gpu: '1' } })
  )
  log('POST /experiments/solver-gpu/runs →', started.status, started.text)
  if (started.status !== 201) {
    throw new Error(`the start was refused: ${started.text}`)
  }
  const run_id = JSON.parse(started.text).run_id

  // The window is the same workbench: the run appears in it, stamped agent.
  await page.locator('aside').getByText('solver-gpu').click()
  await wait_text('agent', 20_000)
  // The overview's last table is the history; the Parameters table comes first.
  const history = (await page.locator('table').last().innerText()).replace(/\n/g, ' | ')
  log('history table:', history)
  if (!history.includes('agent')) {
    throw new Error(`the run does not read as the agent's: ${history}`)
  }
  await shot('agent-run-in-the-window')

  // And it is in the job's own detail, which is what an agent reads back.
  const read_back = JSON.parse((await call(socket_path, 'GET', '/jobs/solver-gpu')).text)
  const run = read_back.runs.find((candidate) => candidate.id === run_id)
  log('the job detail says run', run_id, 'is', run.status, 'origin', JSON.stringify(run.origin))
  if (run.target_cluster !== 'local' || !read_back.target_clusters.includes('beta')) {
    throw new Error('Job detail lost the target or the available clusters')
  }
  if (run.origin !== 'Agent') {
    throw new Error(`origin is ${JSON.stringify(run.origin)}`)
  }

  // Finally: the Rust MCP binary, unchanged, against this socket.
  const replies = await mcp(socket_path, [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        clientInfo: { name: 'drive', version: '0' },
        capabilities: {}
      }
    },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'cocoa_list_jobs', arguments: {} }
    },
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'cocoa_start',
        arguments: {
          experiment: 'solver-gpu',
          target_cluster: 'local',
          parameters: { nodes: '2', gpu: '0' }
        }
      }
    }
  ])
  const by_id = new Map(replies.map((reply) => [reply.id, reply]))
  log('mcp initialize →', by_id.get(1)?.result?.serverInfo?.name)
  const tools = by_id.get(2)?.result?.tools?.map((tool) => tool.name) ?? []
  log('mcp tools/list →', tools.join(', '))
  if (!tools.includes('cocoa_start')) {
    throw new Error('the MCP binary listed no cocoa_start')
  }
  const listed = by_id.get(3)?.result?.content?.[0]?.text ?? ''
  const listed_jobs = JSON.parse(listed).map((job) => job.name)
  if (!listed_jobs.includes('solver-gpu')) {
    throw new Error(`cocoa_list_jobs answered ${listed}`)
  }
  const mcp_start = by_id.get(4)?.result
  const start_text = mcp_start?.content?.[0]?.text ?? ''
  log('mcp cocoa_start →', JSON.stringify(start_text))
  if (mcp_start?.isError !== false) {
    throw new Error(`cocoa_start failed: ${JSON.stringify(mcp_start)}`)
  }
  // Parsed, not merely searched: a reply the client could not frame properly
  // still *contains* the run id, surrounded by chunk sizes.
  const mcp_run_id = JSON.parse(start_text).run_id
  if (typeof mcp_run_id !== 'string') {
    throw new Error(`cocoa_start answered ${start_text}`)
  }

  // History rows show a status dot, not its word, so the socket says when.
  const deadline = Date.now() + 25_000
  for (;;) {
    const runs = JSON.parse((await call(socket_path, 'GET', '/jobs/solver-gpu')).text).runs
    const status = runs.find((candidate) => candidate.id === mcp_run_id)?.status
    if (status === 'Running') {
      break
    }
    if (Date.now() > deadline) {
      throw new Error(`run ${mcp_run_id} never read Running; last ${status}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  await shot('after-mcp-start')

  // It stops the way it started — through the binary, with no modal to
  // confirm — and reads Cancelling until the mock cluster's poll says Cancelled.
  const [cancel_reply] = await mcp(socket_path, [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'cocoa_cancel', arguments: { experiment: 'solver-gpu', run_id: mcp_run_id } }
    }
  ])
  const cancel_text = cancel_reply?.result?.content?.[0]?.text ?? ''
  log('mcp cocoa_cancel →', JSON.stringify(cancel_text))
  if (cancel_reply?.result?.isError !== false) {
    throw new Error(`cocoa_cancel failed: ${JSON.stringify(cancel_reply)}`)
  }
  const statuses = []
  const cancel_deadline = Date.now() + 25_000
  for (;;) {
    const runs = JSON.parse((await call(socket_path, 'GET', '/jobs/solver-gpu')).text).runs
    const status = runs.find((candidate) => candidate.id === mcp_run_id)?.status
    if (statuses.at(-1) !== status) {
      statuses.push(status)
    }
    if (status === 'Cancelled') {
      break
    }
    if (Date.now() > cancel_deadline) {
      throw new Error(`run ${mcp_run_id} never read Cancelled; went ${statuses.join(' → ')}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  log('run', mcp_run_id, 'after cocoa_cancel:', statuses.join(' → '))
  if (statuses[0] !== 'Cancelling') {
    throw new Error(`an accepted cancel should read Cancelling first: ${statuses.join(' → ')}`)
  }
  await shot('after-mcp-cancel')

  // A report regenerated through the binary (§7.3.2, §7.9). The library's
  // postprocess job, launched to fail its first postprocess, ends there with
  // no data: the report alone is refused, and the postprocess asked for with
  // it carries the run to its report.
  const [reduce_start] = await mcp(socket_path, [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'cocoa_start',
        arguments: {
          experiment: 'postprocess-solver',
          target_cluster: 'local',
          parameters: { nodes: '2', reduce: 'fail-once' }
        }
      }
    }
  ])
  if (reduce_start?.result?.isError !== false) {
    throw new Error(`cocoa_start failed: ${JSON.stringify(reduce_start)}`)
  }
  const reduce_run_id = JSON.parse(reduce_start.result.content[0].text).run_id
  const reduce_run = async () => {
    const runs = JSON.parse((await call(socket_path, 'GET', '/jobs/postprocess-solver')).text).runs
    return runs.find((candidate) => candidate.id === reduce_run_id)
  }
  const reads = async (wanted, timeout) => {
    const until = Date.now() + timeout
    for (;;) {
      const run = await reduce_run()
      if (run?.status === wanted) {
        return run
      }
      if (Date.now() > until) {
        throw new Error(`run ${reduce_run_id} never read ${wanted}; last ${run?.status}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  const failed = await reads('Postprocess failed', 45_000)
  log('run', reduce_run_id, 'reads', failed.status, '—', failed.error)

  const regenerate = async (extra) => {
    const [reply] = await mcp(socket_path, [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'cocoa_regenerate_report',
          arguments: { experiment: 'postprocess-solver', run_id: reduce_run_id, ...extra }
        }
      }
    ])
    return reply?.result
  }
  const alone = await regenerate({})
  log('mcp cocoa_regenerate_report, the report alone →', alone?.content?.[0]?.text)
  if (alone?.isError !== true) {
    throw new Error(`a report alone on a run with no data was taken: ${JSON.stringify(alone)}`)
  }
  const both = await regenerate({ postprocess: true })
  log('mcp cocoa_regenerate_report, postprocess first →', both?.content?.[0]?.text)
  if (both?.isError !== false || JSON.parse(both.content[0].text).report_running !== true) {
    throw new Error(`cocoa_regenerate_report failed: ${JSON.stringify(both)}`)
  }
  const done = await reads('Succeeded', 45_000)
  if (done.report_running !== false || done.postprocess?.data_at == null) {
    throw new Error(`the regenerated run reads ${JSON.stringify(done)}`)
  }
  await page.locator('aside').getByText('postprocess-solver').click()
  await shot('after-mcp-regenerate')
  log('the Rust MCP binary drove cocoa-electron unchanged')
}
