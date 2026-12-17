// Mailing a report (convention §7.8): the account in Settings, the
// recipients in the experiment's settings, the switch at launch, and the
// send when the report lands. Resend is a stand-in server here, so the run
// mails nobody.

import http from 'node:http'
import path from 'node:path'

const received = []
const server = http.createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    received.push({ authorization: request.headers.authorization, ...JSON.parse(body) })
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end('{"id":"stand-in"}')
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
server.unref()
process.env.COCOA_RESEND_URL = `http://127.0.0.1:${server.address().port}/emails`

export const folders = ['jobs']

export async function run({ page, shot, log, wait_text }) {
  await wait_text('solver-gpu', 20_000)

  // An experiment without a `[mail]` script offers no switch.
  await page.locator('aside').getByText('flaky-solver').click()
  await page.locator('button.start').click()
  await page.locator('form').waitFor({ timeout: 10_000 })
  if ((await page.getByText('Mail the report').count()) !== 0) {
    throw new Error('flaky-solver has no mail script, yet its launch page offers mail')
  }

  // With one, the switch is there, and held until mail is set up.
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('button.start').click()
  await wait_text('Mail the report')
  const toggle = page.locator('form [data-slot="switch"]')
  if (!(await toggle.isDisabled())) {
    throw new Error('the mail switch is usable before any account is set')
  }
  await shot('launch-mail-not-set-up')

  await page.getByRole('button', { name: 'Open Settings' }).click()
  await page.locator('#resend-key').fill('re_stand_in')
  await page.locator('#mail-from').fill('cocoa <cocoa@example.org>')
  await page.getByRole('button', { name: 'Save' }).click()
  await wait_text('A key is kept')
  await shot('settings')

  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('header').getByRole('button', { name: 'Settings' }).click()
  await page.locator('#mail-recipients').fill('ada@example.org\nbob@example.org')
  await page.getByRole('button', { name: 'Save' }).click()
  await wait_text('Settings saved.')
  await shot('experiment-settings')

  await page.locator('nav .crumb').click()
  await page.locator('button.start').click()
  await wait_text('it is sent to ada@example.org, bob@example.org')
  await page.locator('#param-nodes').fill('8')
  await page.locator('#target-cluster').click()
  await page.getByRole('option', { name: 'local', exact: true }).click()
  await page.locator('#param-gpu').fill('0')
  await toggle.click()
  await shot('launch-mail-on')
  await page.locator('button[type="submit"]').click()

  await wait_text('Sent to ada@example.org, bob@example.org when the report lands', 20_000)
  await shot('run-mail-due')

  // The mock completes at 15 s; the tick reports it and mails the report.
  await wait_text('Succeeded', 40_000)
  await page.getByRole('button', { name: 'Send again' }).waitFor({ timeout: 10_000 })
  log(
    'mail row:',
    (await page.locator('.fact', { hasText: 'Mail' }).last().innerText()).replace(/\n/g, ' | ')
  )
  await shot('run-mail-sent')
  if (received.length !== 1) {
    throw new Error(`expected one mail when the report landed, Resend got ${received.length}`)
  }
  const [mail] = received
  log('mail:', JSON.stringify(mail))
  if (
    mail.authorization !== 'Bearer re_stand_in' ||
    mail.from !== 'cocoa <cocoa@example.org>' ||
    mail.to.join() !== 'ada@example.org,bob@example.org' ||
    !mail.subject.startsWith('solver-gpu run 0: PASS') ||
    !mail.text.includes('residual')
  ) {
    throw new Error('the mail Resend got is not the one the run should send')
  }

  await page.getByRole('button', { name: 'Send again' }).click()
  await wait_text('Mail sent.')
  if (received.length !== 2) {
    throw new Error(`Send again should send one more mail, Resend got ${received.length}`)
  }
  // An agent sends, and starts with the mail on, over the socket (§43).
  const sent = await agent('/experiments/solver-gpu/runs/0/mail')
  log('agent send:', sent.status, JSON.stringify(sent.json))
  if (sent.status !== 200 || received.length !== 3) {
    throw new Error(`the agent's send should send one more mail, Resend got ${received.length}`)
  }
  const refused = await agent('/experiments/flaky-solver/runs', { parameters: {}, mail: true })
  if (refused.status !== 400) {
    throw new Error(`a start with mail on of an experiment with no mail script was not refused`)
  }
  const started = await agent('/experiments/solver-gpu/runs', {
    target_cluster: 'local',
    parameters: { nodes: '4', gpu: '1' },
    mail: true
  })
  log('agent start:', started.status, JSON.stringify(started.json))
  if (started.status !== 201 || started.json.mail !== true) {
    throw new Error('the agent could not start a run with its mail on')
  }
  await page.locator('nav').getByText('solver-gpu').first().click()
  await wait_text('Succeeded', 20_000)
  const deadline = Date.now() + 60_000
  while (received.length < 4 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  if (received.length !== 4 || !received[3].subject.startsWith('solver-gpu run 1:')) {
    throw new Error(`the agent's run should mail its report, Resend got ${received.length}`)
  }
}

/** One POST over the agent socket, as an agent makes it. */
function agent(route, body) {
  const socketPath =
    process.env.COCOA_SOCKET_PATH ?? path.resolve(import.meta.dirname, '../../.drive/cocoa.sock')
  return new Promise((resolve, reject) => {
    const call = http.request({ socketPath, path: route, method: 'POST' }, (response) => {
      let text = ''
      response.on('data', (chunk) => (text += chunk))
      response.on('end', () => resolve({ status: response.statusCode, json: JSON.parse(text) }))
    })
    call.on('error', reject)
    call.end(body === undefined ? '' : JSON.stringify(body))
  })
}
