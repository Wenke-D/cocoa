// Manifest loading and validation (convention §2–§4). A manifest either loads
// or it does not; a folder whose manifest is broken stays visible with its
// error rather than being dropped.

import fs from 'node:fs'
import path from 'node:path'
import { parse as parseToml } from 'smol-toml'
import type { ParamSpec, ParamType } from '@shared/params'
import { EngineError } from './errors'
import * as template from './template'
import { split_command } from './words'

export type Kind = 'job' | 'campaign'

/** A `command` value, split into argv at load time. Lexical only. */
export interface Command {
  words: string[]
  /** The manifest's original string, for display and errors. */
  display: string
}

/** A job's `[postprocess]` script (§7.9): its command, and how long it may run. */
export interface Postprocess extends Command {
  /** The manifest's `timeout`, in milliseconds; `null` leaves it to cocoa's default. */
  timeout: number | null
}

export interface JobManifest {
  kind: 'job'
  name: string
  description?: string
  /** The clusters a run can go to, in the manifest's order; each start picks one (§2). */
  target_clusters: string[]
  /** Relative path of the template inside the folder. */
  template: string
  render_params: ParamSpec[]
  launch: Command
  launch_params: ParamSpec[]
  poll: Command
  /** Produces a run's data before its report; `null` when the job has none (§7.9). */
  postprocess: Postprocess | null
  report: Command
  cancel: Command
  /** Whether what the job runs is in place, asked before every start (§7.5). */
  check: Command
  /** Puts it in place when `check` says it is stale (§7.6). */
  deploy: Command
  /** Opens a viewer on a reported run, by hand; `null` when the job has none (§7.7). */
  visualize: Command | null
  /** Writes the mail that carries a run's report; `null` when the job has none (§7.8). */
  mail: Command | null
}

export interface CampaignManifest {
  kind: 'campaign'
  name: string
  description?: string
  plan: Command
  plan_params: ParamSpec[]
  report: Command
  /** Opens a viewer on a reported run, by hand; `null` when the campaign has none (§8.4). */
  visualize: Command | null
  /** Writes the mail that carries a run's report; `null` when the campaign has none (§8.6). */
  mail: Command | null
}

export type Manifest = JobManifest | CampaignManifest

function parse_command(raw: string, manifest_path: string, key: string): Command {
  let words: string[]
  try {
    words = split_command(raw)
  } catch (cause) {
    throw EngineError.manifest(manifest_path, `${key} ${(cause as Error).message}`)
  }
  if (words.length === 0) {
    throw EngineError.manifest(manifest_path, `${key} command is empty`)
  }
  return { words, display: raw }
}

/** An optional script's `[key]` table: its command, or `null` when the table is absent. */
function optional_command(value: unknown, manifest_path: string, key: string): Command | null {
  if (value === undefined) {
    return null
  }
  const table = as_table(value)
  if (table === null) {
    throw EngineError.manifest(manifest_path, `\`${key}\` must be a table`)
  }
  reject_unknown_keys(table, ['command'], manifest_path)
  return parse_command(
    require_string(table.command, manifest_path, `[${key}].command`),
    manifest_path,
    `[${key}].command`
  )
}

/** The optional `[postprocess]` table: a command, and a `timeout` in seconds. */
function optional_postprocess(value: unknown, manifest_path: string): Postprocess | null {
  if (value === undefined) {
    return null
  }
  const table = as_table(value)
  if (table === null) {
    throw EngineError.manifest(manifest_path, '`postprocess` must be a table')
  }
  reject_unknown_keys(table, ['command', 'timeout'], manifest_path)
  const timeout = table.timeout
  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0)
  ) {
    throw EngineError.manifest(
      manifest_path,
      '`[postprocess].timeout` must be a positive number of seconds'
    )
  }
  return {
    ...parse_command(
      require_string(table.command, manifest_path, '[postprocess].command'),
      manifest_path,
      '[postprocess].command'
    ),
    timeout: timeout === undefined ? null : Math.round(timeout * 1000)
  }
}

type TomlTable = Record<string, unknown>

function as_table(value: unknown): TomlTable | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as TomlTable)
    : null
}

function reject_unknown_keys(table: TomlTable, allowed: string[], manifest_path: string): void {
  for (const key of Object.keys(table)) {
    if (!allowed.includes(key)) {
      throw EngineError.manifest(manifest_path, `invalid manifest: unknown field \`${key}\``)
    }
  }
}

function require_name(value: unknown, manifest_path: string): string {
  if (value === undefined) {
    throw EngineError.manifest(manifest_path, 'missing required key `name`')
  }
  if (typeof value !== 'string' || value === '') {
    throw EngineError.manifest(manifest_path, '`name` must be a non-empty string')
  }
  return value
}

/**
 * A job's top-level `target_clusters` (convention §2): a non-empty list of
 * distinct names, none blank. Required, with no default: a manifest without
 * it does not load until its author says where its runs can go.
 */
function require_targets(value: unknown, manifest_path: string): string[] {
  if (value === undefined) {
    throw EngineError.manifest(
      manifest_path,
      'missing required key `target_clusters`: the clusters a run of this job can go to, ' +
        'one of which each start picks (convention §2)'
    )
  }
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((item) => typeof item !== 'string' || item.trim() === '' || item.includes('\0'))
  ) {
    throw EngineError.manifest(
      manifest_path,
      '`target_clusters` must be a non-empty list of non-blank strings without NUL'
    )
  }
  const seen = new Set<string>()
  for (const item of value as string[]) {
    if (seen.has(item)) {
      throw EngineError.manifest(manifest_path, `\`target_clusters\` lists \`${item}\` twice`)
    }
    seen.add(item)
  }
  return [...(value as string[])]
}

function require_string(value: unknown, manifest_path: string, key: string): string {
  if (typeof value !== 'string') {
    throw EngineError.manifest(manifest_path, `missing required key \`${key}\``)
  }
  return value
}

const PARAM_TYPES: readonly ParamType[] = ['string', 'enum']

/**
 * A `params` list: one table per parameter (convention §2.1), in the order the
 * form will show them. A list of bare names, the shape older manifests use, is
 * refused with the table shape spelled out.
 */
function require_params(value: unknown, manifest_path: string, key: string): ParamSpec[] {
  if (value === undefined) {
    throw EngineError.manifest(manifest_path, `missing required key \`${key}\``)
  }
  if (!Array.isArray(value)) {
    throw EngineError.manifest(manifest_path, `\`${key}\` must be a list of tables`)
  }
  if (value.some((item) => typeof item === 'string')) {
    throw EngineError.manifest(
      manifest_path,
      `\`${key}\` is a list of tables now: one \`[[${key.slice(1).replace('].', '.')}]]\` per ` +
        'parameter, with `name`, `type` and `description` (convention §2.1)'
    )
  }
  const specs: ParamSpec[] = []
  const seen = new Set<string>()
  for (const [index, item] of value.entries()) {
    const table = as_table(item)
    if (table === null) {
      throw EngineError.manifest(manifest_path, `\`${key}\` entry ${index + 1} is not a table`)
    }
    const spec = require_param(table, manifest_path, `${key}[${index + 1}]`)
    if (seen.has(spec.name)) {
      throw EngineError.manifest(
        manifest_path,
        `\`${key}\` declares duplicate parameter \`${spec.name}\``
      )
    }
    seen.add(spec.name)
    specs.push(spec)
  }
  return specs
}

function require_param(table: TomlTable, manifest_path: string, where: string): ParamSpec {
  reject_unknown_keys(table, ['name', 'type', 'values', 'list', 'description'], manifest_path)
  const name = table.name
  if (typeof name !== 'string' || name === '') {
    throw EngineError.manifest(manifest_path, `${where} needs a non-empty \`name\``)
  }
  const at = `parameter \`${name}\``
  const type = table.type
  if (typeof type !== 'string' || !PARAM_TYPES.includes(type as ParamType)) {
    throw EngineError.manifest(manifest_path, `${at} needs a \`type\` of \`string\` or \`enum\``)
  }
  const description = table.description
  if (typeof description !== 'string' || description.trim() === '') {
    throw EngineError.manifest(manifest_path, `${at} needs a \`description\``)
  }
  const list = table.list
  if (list !== undefined && typeof list !== 'boolean') {
    throw EngineError.manifest(manifest_path, `${at}: \`list\` must be true or false`)
  }
  const values = table.values
  if (type === 'enum') {
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      values.some((item) => typeof item !== 'string' || item.trim() === '')
    ) {
      throw EngineError.manifest(
        manifest_path,
        `${at} is an enum and needs \`values\`, a non-empty list of non-empty strings`
      )
    }
    const seen = new Set<string>()
    for (const item of values as string[]) {
      if (seen.has(item)) {
        throw EngineError.manifest(manifest_path, `${at} lists the value \`${item}\` twice`)
      }
      seen.add(item)
    }
  } else if (values !== undefined) {
    throw EngineError.manifest(manifest_path, `${at}: only an enum takes \`values\``)
  }
  return {
    name,
    type: type as ParamType,
    values: type === 'enum' ? [...(values as string[])] : null,
    list: list === true,
    description
  }
}

function require_table(value: unknown, manifest_path: string, name: string): TomlTable {
  const table = as_table(value)
  if (table === null) {
    throw EngineError.manifest(manifest_path, `missing required table \`[${name}]\``)
  }
  return table
}

function require_file_in_folder(folder: string, manifest_path: string, rel: string): string {
  const joined = path.join(folder, rel)
  let canonical: string
  try {
    canonical = fs.realpathSync(joined)
  } catch {
    throw EngineError.manifest(
      manifest_path,
      `\`[render].template\` \`${rel}\` is not a file in the folder`
    )
  }
  if (!fs.statSync(canonical).isFile()) {
    throw EngineError.manifest(
      manifest_path,
      `\`[render].template\` \`${rel}\` is not a file in the folder`
    )
  }
  let folder_canonical: string
  try {
    folder_canonical = fs.realpathSync(folder)
  } catch (cause) {
    throw EngineError.io(folder, cause)
  }
  if (!canonical.startsWith(folder_canonical + path.sep)) {
    throw EngineError.manifest(
      manifest_path,
      `\`[render].template\` \`${rel}\` must be inside the folder`
    )
  }
  return canonical
}

/** The `kind` a manifest declares, even one that does not load; `null` when it cannot be read. */
export function declared_kind(folder: string): Kind | null {
  try {
    const { kind } = parseToml(fs.readFileSync(path.join(folder, 'cocoa.toml'), 'utf8'))
    return kind === 'job' || kind === 'campaign' ? kind : null
  } catch {
    return null
  }
}

/** Loads and validates `folder/cocoa.toml` (convention §4). */
export function load_manifest(folder: string): Manifest {
  const manifest_path = path.join(folder, 'cocoa.toml')
  let stat: fs.Stats
  try {
    stat = fs.statSync(manifest_path)
  } catch {
    throw EngineError.manifest(folder, 'no cocoa.toml in this folder')
  }
  if (!stat.isFile()) {
    throw EngineError.manifest(folder, 'no cocoa.toml in this folder')
  }
  let text: string
  try {
    text = fs.readFileSync(manifest_path, 'utf8')
  } catch (cause) {
    throw EngineError.io(manifest_path, cause)
  }
  let value: TomlTable
  try {
    value = parseToml(text)
  } catch (cause) {
    throw EngineError.manifest(
      manifest_path,
      `cocoa.toml does not parse: ${(cause as Error).message}`
    )
  }

  const kind = typeof value.kind === 'string' ? value.kind : ''
  if (kind === 'job') {
    return load_job(folder, manifest_path, value)
  }
  if (kind === 'campaign') {
    return load_campaign(manifest_path, value)
  }
  if (kind === '') {
    throw EngineError.manifest(manifest_path, 'missing required key `kind`')
  }
  throw EngineError.manifest(
    manifest_path,
    `\`kind\` must be \`job\` or \`campaign\`, found \`${kind}\``
  )
}

function load_job(folder: string, manifest_path: string, raw: TomlTable): JobManifest {
  reject_unknown_keys(
    raw,
    [
      'kind',
      'name',
      'description',
      'target_clusters',
      'render',
      'launch',
      'poll',
      'postprocess',
      'report',
      'cancel',
      'check',
      'deploy',
      'visualize',
      'mail'
    ],
    manifest_path
  )

  const name = require_name(raw.name, manifest_path)
  const target_clusters = require_targets(raw.target_clusters, manifest_path)
  const render = require_table(raw.render, manifest_path, 'render')
  reject_unknown_keys(render, ['template', 'params'], manifest_path)
  const launch = require_table(raw.launch, manifest_path, 'launch')
  reject_unknown_keys(launch, ['command', 'params'], manifest_path)
  const poll = require_table(raw.poll, manifest_path, 'poll')
  reject_unknown_keys(poll, ['command'], manifest_path)
  const report = require_table(raw.report, manifest_path, 'report')
  reject_unknown_keys(report, ['command'], manifest_path)
  const cancel = require_table(raw.cancel, manifest_path, 'cancel')
  reject_unknown_keys(cancel, ['command'], manifest_path)
  const check = require_table(raw.check, manifest_path, 'check')
  reject_unknown_keys(check, ['command'], manifest_path)
  const deploy = require_table(raw.deploy, manifest_path, 'deploy')
  reject_unknown_keys(deploy, ['command'], manifest_path)

  const template_name = require_string(render.template, manifest_path, '[render].template')
  const render_params = require_params(render.params, manifest_path, '[render].params')
  const launch_params = require_params(launch.params, manifest_path, '[launch].params')

  const launch_names = new Set(launch_params.map((param) => param.name))
  const overlap = render_params.filter((param) => launch_names.has(param.name))
  if (overlap.length > 0) {
    throw EngineError.manifest(
      manifest_path,
      `parameter \`${overlap[0].name}\` appears in both \`[render].params\` and \`[launch].params\``
    )
  }

  const template_abs = require_file_in_folder(folder, manifest_path, template_name)
  let source: string
  try {
    source = fs.readFileSync(template_abs, 'utf8')
  } catch (cause) {
    throw EngineError.io(template_abs, cause)
  }
  try {
    template.analyze(
      source,
      render_params.map((param) => param.name)
    )
  } catch (cause) {
    throw EngineError.manifest(
      template_abs,
      `template does not match \`[render].params\`: ${(cause as Error).message}`
    )
  }

  return {
    kind: 'job',
    name,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    target_clusters,
    template: template_name,
    render_params: render_params,
    launch: parse_command(
      require_string(launch.command, manifest_path, '[launch].command'),
      manifest_path,
      '[launch].command'
    ),
    launch_params: launch_params,
    poll: parse_command(
      require_string(poll.command, manifest_path, '[poll].command'),
      manifest_path,
      '[poll].command'
    ),
    postprocess: optional_postprocess(raw.postprocess, manifest_path),
    report: parse_command(
      require_string(report.command, manifest_path, '[report].command'),
      manifest_path,
      '[report].command'
    ),
    cancel: parse_command(
      require_string(cancel.command, manifest_path, '[cancel].command'),
      manifest_path,
      '[cancel].command'
    ),
    check: parse_command(
      require_string(check.command, manifest_path, '[check].command'),
      manifest_path,
      '[check].command'
    ),
    deploy: parse_command(
      require_string(deploy.command, manifest_path, '[deploy].command'),
      manifest_path,
      '[deploy].command'
    ),
    visualize: optional_command(raw.visualize, manifest_path, 'visualize'),
    mail: optional_command(raw.mail, manifest_path, 'mail')
  }
}

function load_campaign(manifest_path: string, raw: TomlTable): CampaignManifest {
  if (raw.target_clusters !== undefined) {
    throw EngineError.manifest(
      manifest_path,
      'a campaign has no `target_clusters`: its plan names a target cluster for each call'
    )
  }
  reject_unknown_keys(
    raw,
    ['kind', 'name', 'description', 'plan', 'report', 'visualize', 'mail'],
    manifest_path
  )

  const name = require_name(raw.name, manifest_path)
  const plan = require_table(raw.plan, manifest_path, 'plan')
  reject_unknown_keys(plan, ['command', 'params'], manifest_path)
  const report = require_table(raw.report, manifest_path, 'report')
  reject_unknown_keys(report, ['command'], manifest_path)

  return {
    kind: 'campaign',
    name,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    plan: parse_command(
      require_string(plan.command, manifest_path, '[plan].command'),
      manifest_path,
      '[plan].command'
    ),
    plan_params: require_params(plan.params, manifest_path, '[plan].params'),
    report: parse_command(
      require_string(report.command, manifest_path, '[report].command'),
      manifest_path,
      '[report].command'
    ),
    visualize: optional_command(raw.visualize, manifest_path, 'visualize'),
    mail: optional_command(raw.mail, manifest_path, 'mail')
  }
}
