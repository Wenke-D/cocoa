// The socket's self-description, served from the socket itself.

import type { AgentResponse } from './answer'
import { json } from './answer'

/**
 * What this socket is and everything it answers. The surface it describes is
 * `app.ts`'s route table — change one, change the other.
 */
export function help(): AgentResponse {
  return json(200, {
    what:
      'cocoa is a local workbench for experiment folders. An experiment is a folder with a ' +
      'manifest and its own scripts (check, deploy, launch, poll, report, cancel, and an ' +
      'optional postprocess that produces a run’s data before its report); cocoa ' +
      'starts runs through ' +
      'those scripts, tracks each run’s status, and collects reports. This socket is the ' +
      'agent interface — the same engine the window drives, reached over HTTP/1.1 on a Unix ' +
      'socket.',
    manual:
      'Read before working on experiments: https://github.com/Wenke-D/cocoa/blob/main/manual.ai.md ' +
      '(raw: https://raw.githubusercontent.com/Wenke-D/cocoa/main/manual.ai.md) — the rules an ' +
      'agent works by, how an experiment’s scripts are written, and what a report should say.',
    how_to_reach_it:
      'curl --unix-socket ~/.local/share/cocoa/cocoa.sock http://localhost/<path> ' +
      '(COCOA_SOCKET_PATH overrides the location), or the bundled `cocoa-mcp-server` binary, ' +
      'which serves these routes as MCP tools.',
    which_window:
      'Each cocoa window is one directory, and experiment names are unique only in it. Every ' +
      '/jobs, /campaigns and /experiments request is for one window: the one whose directory ' +
      'holds the X-Cocoa-Directory header’s path (percent-encoded; the MCP server sends its ' +
      'working directory, or the last cocoa_open’s), else the only one below that path. ' +
      'Without the header it is the only open window. 409 lists the open directories when ' +
      'none or several fit.',
    which_experiments:
      'A window lists the folders with a cocoa.toml in its directory and up to two levels ' +
      'below it; nothing is looked for below a folder that has one. A new experiment folder ' +
      'is listed within one refresh, about 3 seconds. Nothing is registered. cocoa follows ' +
      'runs only while their window is open, and catches up when it opens again.',
    local_by_design:
      'Every caller is on this machine, so detail responses carry file *locations* — the ' +
      'experiment folder, a run’s directory and record, a report file — rather than file ' +
      'contents. Read them straight from disk.',
    endpoints: [
      { method: 'GET', path: '/help', answers: 'this document' },
      {
        method: 'GET',
        path: '/workspaces',
        answers: 'the open directories, one per cocoa window: [{directory}]'
      },
      {
        method: 'POST',
        path: '/workspaces',
        body: { path: '/absolute/directory' },
        answers:
          'opens that directory in a window, as the user’s Open Folder does. 201 with ' +
          '{directory, already, jobs, campaigns}; 200 and already: true when it is open, or is ' +
          'inside the open `directory`. 400 with the reason for a path that is not absolute or ' +
          'not a directory, or a directory that contains an open one.'
      },
      {
        method: 'GET',
        path: '/jobs',
        answers:
          'every Job in the window: name, folder, target_clusters, declared parameters, whether its reports ' +
          'can be mailed (mailable), run tallies'
      },
      {
        method: 'GET',
        path: '/campaigns',
        answers: 'every Campaign, in the same shape without target_clusters'
      },
      {
        method: 'GET',
        path: '/jobs/{name}',
        answers:
          'one Job with target_clusters and its runs, oldest first. Each run has its recorded target_cluster and file locations ' +
          '(run_dir, record, report, attachments, data), whether its report is on its way ' +
          '(report_running) or locked (report_locked), and its mail: {on, sent_at, sent_to, ' +
          'error}, or null for a Job with no mail script. A run is a sequence of steps, and ' +
          'its status names the step it is at or the step that ended it: Deploying or ' +
          'Deploy failed; Starting or Launch failed; Pending, Running, Cancelling, then ' +
          'Completed, Failed or Cancelled, which are the cluster’s word on the execution; ' +
          'Postprocessing or Postprocess failed; Reporting or Report failed; Succeeded. A ' +
          'step that fails ends the run: no later step runs, so a Failed run has no ' +
          'postprocess, no report and no mail. Failed means the experiment’s execution ' +
          'failed, with the reason its poll gave in error; every other “… failed” is a step ' +
          'cocoa ran, with the diagnostic in error. ' +
          'For a Job with a postprocess script, ' +
          'postprocess is {at, error, data_at}: when the last postprocess ended, why it ' +
          'failed (null when it succeeded), and when the data in location.data were written ' +
          '(null, with location.data, while the run has none). A failed postprocess keeps ' +
          'the data of an earlier one. postprocess is null for a Job with no such script'
      },
      {
        method: 'GET',
        path: '/campaigns/{name}',
        answers:
          'one Campaign and its runs, each with the calls it dispatched, read-only historical_runs ' +
          '(job, run_id, problem) used by its report, its locations ' +
          '(run_dir, record, members, report), and whether its report is running ' +
          '(report_running) or locked (report_locked), and its mail as a Job run’s. A call’s ' +
          'target_cluster and run_id identify its current run. attempts lists the earlier runs a person replaced, ' +
          'oldest first. A Campaign run’s status is derived from its members: Starting, ' +
          'Running or Cancelling while any is active; then the first step, in a run’s order ' +
          'of steps, that failed in any member (Failed only when a member’s execution failed; ' +
          'Launch failed also when a planned call never became a run); else Cancelled; else ' +
          'Reporting, then Succeeded or Report failed, by its own report. Member missing ' +
          'means a member’s run cannot be found. Each call’s own status is in /jobs/{name}'
      },
      {
        method: 'POST',
        path: '/experiments/{name}/runs',
        body: {
          target_cluster: '<Job target only>',
          parameters: { '<declared name>': '<value>' },
          mail: false
        },
        answers:
          'starts the Job or Campaign; 201 with {run_id}. For a Job, pass one of its target_clusters as target_cluster. Omit it for a Campaign. Every declared parameter must be ' +
          'supplied, shaped as declared — GET /jobs/{name} lists them with type, values and ' +
          'description: a string, or a list of strings for a list, each ' +
          'enum value one of its `values`. Every start runs the Job’s check first (a Campaign ' +
          'start checks each Job and target pair once): CURRENT launches at once and the run ' +
          'appears STARTING; STALE runs the Job’s deploy first and the run appears DEPLOYING ' +
          'until it is done (a failed deploy leaves it Deploy failed, with the output in error and ' +
          'deploy.error); CONFLICT refuses the start with a 400 carrying the check’s reason, ' +
          'and nothing is recorded — start again once what it names is over. A start made ' +
          'while that Job is checking or deploying waits for it. The submission id and ' +
          'status advance in /jobs/{name} as the scripts answer; each run’s deploy says ' +
          'what its check found. `mail: true` turns the run’s mail on, for an experiment ' +
          'that is mailable: when the run finishes and its report lands with nobody stepping ' +
          'in, cocoa mails the report to the recipients the user set for the experiment; the ' +
          'answer then carries mail: true. Set it only when the user asks for the result by ' +
          'mail. 400, and nothing started, for an experiment with no mail script. A ' +
          'regenerate turns the switch off again.'
      },
      {
        method: 'POST',
        path: '/experiments/{name}/runs/{run_id}/report',
        answers:
          'regenerates a run’s report: runs its report script again, by hand, overwriting ' +
          'the report — for a Job run that is Succeeded, Report failed or Postprocess failed ' +
          '(its execution completed), and for a Campaign run whose own report has run. ' +
          '202 with {run_id, report_running, location: {report}, follow} as soon as the ' +
          'report is due; it runs on cocoa’s next refresh, up to the report timeout. Follow ' +
          'the `follow` read until the run’s report_running is false: the run then reads ' +
          'Succeeded, or Report failed with its error. 404 for an unknown ' +
          'experiment or run; 400 for a run that cannot be reported, one whose report is ' +
          'already running, or one whose report is locked. For a Campaign run, the body ' +
          '{"members": true} re-runs every member’s report first, then the campaign’s, all ' +
          'or nothing: 400 when any member cannot be reported or its report is locked. The ' +
          'campaign run’s report_running stays true through both; a member’s report that ' +
          'fails stops it there, and the campaign’s report is left as it was. For a run of ' +
          'a Job with a postprocess script, an empty body or {"postprocess": false} runs the ' +
          'report alone on the data the run has, and never the postprocess: 400 when the run ' +
          'has no data. {"postprocess": true} runs the postprocess ' +
          'first, which can take an hour and reaches the cluster; a postprocess that fails ' +
          'leaves the run Postprocess failed with the old data and the old report ' +
          'kept, and the report is not run. 400 for a Job with no postprocess script. For a ' +
          'Campaign run, {"members": true, "postprocess": true} runs the postprocess of each ' +
          'member whose Job has one before that member’s report; 400 without members, or ' +
          'when no member’s Job has a postprocess script.'
      },
      {
        method: 'POST',
        path: '/experiments/{name}/runs/{run_id}/report/lock',
        answers:
          'locks or unlocks a Job run’s or a Campaign run’s report, body {"locked": true} or ' +
          '{"locked": false}. A locked report is not regenerated and its run is not deleted ' +
          '— nor, for a Campaign member, its Campaign run — until it is unlocked; it is the ' +
          'user’s, so lock or unlock one only when they ask. 200 with {run_id, report_locked}; ' +
          'asking for the state it is already in changes nothing. 404 for an unknown ' +
          'experiment or run; 400 for a malformed body, a run with no report to lock, or one ' +
          'whose report is being generated.'
      },
      {
        method: 'POST',
        path: '/experiments/{name}/runs/{run_id}/mail',
        answers:
          'sends a Job run’s or a Campaign run’s mail now, as the run page’s Send does: runs ' +
          'the experiment’s mail script and mails what it wrote to the recipients the user ' +
          'set for the experiment, through the user’s mail account. It reaches people, so ' +
          'send only when the user asks. 200 with {run_id, sent_to} once it has gone, which ' +
          'may take a minute; 404 for an unknown experiment or run; 400 with the reason for ' +
          'an experiment with no mail script, a run with no report or one being generated, ' +
          'no mail account or no recipients in the user’s settings (the user sets those in ' +
          'the window; this interface cannot), a mail script that failed, or the mail ' +
          'service’s refusal. The run’s mail then says the same: sent_at and sent_to, or error.'
      },
      {
        method: 'POST',
        path: '/experiments/{name}/runs/{run_id}/cancel',
        answers:
          'cancels a Job or Campaign run through the Job’s own cancel script, as the window’s ' +
          'Cancel does — but with no confirmation: asking is deciding. A Campaign run cancels ' +
          'each of its still-active member runs; members that finished keep their results, and ' +
          'runs of the same Jobs started outside it are untouched. Cancelling one member run, ' +
          'under its own Job, leaves the Campaign run and its other members running. 202 with ' +
          '{run_id, follow} once the cancel script has accepted: the run reads Cancelling until ' +
          'a poll confirms it Cancelled — follow GET /jobs/{name} or /campaigns/{name}. 404 for ' +
          'an unknown experiment or run; 400 with the reason for a run that has already ended, ' +
          'is still deploying or launching, is already Cancelling, or whose cancel script ' +
          'failed (the run keeps its status) — for a Campaign, naming the member that did not ' +
          'stop.'
      }
    ]
  })
}
