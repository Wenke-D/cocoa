//! The tools an agent is offered, and each one's request over the socket.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::open_directory::open_directory;
use crate::percent_encode::percent_encode;
use crate::socket_client::http;

pub(crate) fn tools() -> Value {
    let no_arguments = json!({ "type": "object", "properties": {} });
    let by_name = json!({
        "type": "object",
        "properties": { "name": { "type": "string", "description": "The experiment's name (unique in its window)." } },
        "required": ["name"],
    });
    json!([
        {
            "name": "cocoa_help",
            "description": "What cocoa is and everything this interface answers. Call this first.",
            "inputSchema": no_arguments,
        },
        {
            "name": "cocoa_open",
            "description": "Open a folder in cocoa, in a window on the user's screen. The window lists every experiment in the folder and up to two levels below it. The other tools then answer for that folder. Call it when a tool answers that cocoa is not answering, or that no window is open on your directory. Starts the user's installed cocoa if it is not running, and waits until it answers (up to 30 s). Returns the folder of the window and the names of its jobs and campaigns. `already: true` means that the folder was open, or is inside the open folder that the answer names. Refused, with the reason, for a path that is not an absolute path to a folder, or a folder that contains one that is open. Open the folder that holds the project's experiments, not each experiment. A new experiment in an open folder needs no call: it is listed within a few seconds. The window stays open after you are done.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "The folder's absolute path. Default: the folder that cocoa_open last opened, else your working directory." },
                },
            },
        },
        {
            "name": "cocoa_list_jobs",
            "description": "Every Job in the window: name, folder, target_clusters, declared parameters, run tallies.",
            "inputSchema": no_arguments,
        },
        {
            "name": "cocoa_list_campaigns",
            "description": "Every Campaign in the window (a fan-out launcher over existing Jobs), same shape.",
            "inputSchema": no_arguments,
        },
        {
            "name": "cocoa_job",
            "description": "One Job with its target_clusters and its runs, oldest first, each with its recorded target_cluster. Each run carries file locations (run_dir, record, report, attachments, data) to read directly from disk. For a Job with a postprocess script, `data` is the directory of the run's postprocess data (null while it has none), `postprocess` says how the last postprocess went. A run's `status` names the step it is at or the step that ended it: Deploying or Deploy failed, Starting or Launch failed, Pending/Running/Cancelling then Completed, Failed or Cancelled, Postprocessing or Postprocess failed, Reporting or Report failed, Succeeded. A failed step ends the run. `Failed` means the experiment's execution failed, so the run has no postprocess, report or mail, and `error` has the reason its poll gave; every other `… failed` is a step cocoa ran, with the diagnostic in `error`.",
            "inputSchema": by_name,
        },
        {
            "name": "cocoa_campaign",
            "description": "One Campaign and its runs, each with its dispatched calls, read-only `historical_runs` used for aggregation and its file locations. A Campaign run's `status` is derived from its members: once all have ended it names the first step, in a run's order of steps, that failed in any of them (`Failed` only when a member's execution failed), else Cancelled, else its own report's step. `Member missing` means a member's run cannot be found. Read each call's own status with cocoa_job.",
            "inputSchema": by_name,
        },
        {
            "name": "cocoa_start",
            "description": "Start a Job or Campaign by name. For a Job supply target_cluster, one of its target_clusters. Omit it for a Campaign. Every declared parameter must be supplied, shaped as declared (cocoa_job lists them with type, values and description). Every start runs the Job's check first: the run appears Starting at once, or Deploying while a stale Job is deployed first; a check that answers CONFLICT refuses the start with its reason and records nothing. Returns the run id; the run advances as its scripts answer. `mail: true` turns the run's mail on, for an experiment that cocoa_list_jobs or cocoa_list_campaigns shows as `mailable`: when the run finishes and its report lands with nobody stepping in, cocoa mails the report to the recipients the user set for the experiment. Set it only when the user asks for the result by mail. Refused, and nothing started, for an experiment with no mail script.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "experiment": { "type": "string", "description": "The experiment's name." },
                    "target_cluster": { "type": "string", "description": "Required for a Job. Select one name from its target_clusters. Omit for Campaigns." },
                    "parameters": {
                        "type": "object",
                        "description": "One value per declared parameter: a string for `string` and `enum` (one of its `values`), a non-empty array of strings for a `list` of either. Nothing is coerced; a yes/no parameter is an enum whose value is the word.",
                        "additionalProperties": {
                            "oneOf": [
                                { "type": "string" },
                                { "type": "array", "items": { "type": "string" }, "minItems": 1 }
                            ]
                        },
                    },
                    "mail": { "type": "boolean", "description": "true to mail the report when it lands. Default: false." },
                },
                "required": ["experiment"],
            },
        },
        {
            "name": "cocoa_send_mail",
            "description": "Send a Job run's or a Campaign run's mail now, as the run page's Send button does: cocoa runs the experiment's mail script and mails what it wrote to the recipients the user set for the experiment, through the user's mail account. It reaches people, so send only when the user asks. Returns who it went to; it may take a minute. Refused, with the reason, for an experiment with no mail script, a run with no report or one whose report is being generated, a missing mail account or no recipients (the user sets both in the window; you cannot), a mail script that failed, or the mail service's refusal. The run's `mail` in cocoa_job or cocoa_campaign then says the same.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "experiment": { "type": "string", "description": "The Job's or Campaign's name." },
                    "run_id": { "type": "string", "description": "The run's id, as cocoa_job or cocoa_campaign lists it (ids are per experiment)." },
                },
                "required": ["experiment", "run_id"],
            },
        },
        {
            "name": "cocoa_cancel",
            "description": "Cancel a Job or Campaign run through the Job's own cancel script, as the window's Cancel does but with no confirmation — cancel only a run the user asked you to stop, or one you started yourself. A Campaign run cancels each of its still-active member runs; finished members keep their results. A member run cancelled under its own Job leaves its Campaign run and siblings running. Accepted means the run reads Cancelling: follow it with cocoa_job or cocoa_campaign until a poll confirms Cancelled. Refused, with the reason, for a run that has ended, is still deploying or launching, is already Cancelling, or whose cancel script failed (the run keeps its status).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "experiment": { "type": "string", "description": "The Job's or Campaign's name." },
                    "run_id": { "type": "string", "description": "The run's id, as cocoa_job or cocoa_campaign lists it (ids are per experiment)." },
                },
                "required": ["experiment", "run_id"],
            },
        },
        {
            "name": "cocoa_lock_report",
            "description": "Lock or unlock a Job run's or a Campaign run's report, as the report row's Lock button does. A locked report is the user's to keep: it is not regenerated, and its run is not deleted (nor, for a Campaign member, its Campaign run) until it is unlocked. Lock or unlock one only when the user asks. Returns the state the report is now in; asking for the state it is already in changes nothing. Refused, with the reason, for a run with no report to lock, or one whose report is being generated.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "experiment": { "type": "string", "description": "The Job's or Campaign's name." },
                    "run_id": { "type": "string", "description": "The run's id, as cocoa_job or cocoa_campaign lists it (ids are per experiment)." },
                    "locked": { "type": "boolean", "description": "true to lock the report, false to unlock it." },
                },
                "required": ["experiment", "run_id", "locked"],
            },
        },
        {
            "name": "cocoa_regenerate_report",
            "description": "Regenerate a Job run's or a Campaign run's report, as the report row's Regenerate button does: cocoa runs the report script again and overwrites the report. The run's work on the cluster does not run again. It needs a Job run that is Succeeded, Report failed or Postprocess failed, or a Campaign run whose own report has run; cocoa refuses a locked report and one already running. cocoa answers at once, before the report is done: read cocoa_job or cocoa_campaign until the run's `report_running` is false, then read its `status` and `error`. For a Job with a postprocess script, the default runs the report alone on the data the run has, and is refused when the run has none; `postprocess: true` runs the postprocess first, which can take an hour and reaches the cluster, so pass it only when the user asked for new postprocessing, the postprocess script changed, or cocoa refused the report alone for want of data. For a Campaign run, `members: true` regenerates every member's report first, then the Campaign's; with `postprocess: true` too, each member that has a postprocess script runs it first. Regenerating empties the run's attachments and turns its automatic mail off.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "experiment": { "type": "string", "description": "The Job's or Campaign's name." },
                    "run_id": { "type": "string", "description": "The run's id, as cocoa_job or cocoa_campaign lists it (ids are per experiment)." },
                    "postprocess": { "type": "boolean", "description": "true to run the postprocess before the report. Default: false, the report alone." },
                    "members": { "type": "boolean", "description": "For a Campaign run: true to regenerate every member's report before the Campaign's. Default: false." },
                },
                "required": ["experiment", "run_id"],
            },
        },
    ])
}

pub(crate) fn call_tool(name: &str, arguments: &Value) -> Result<Value, (i64, String)> {
    let outcome = match name {
        // A cocoa that cannot be started is the agent's to report, so it is a
        // tool result too.
        "cocoa_open" => open_directory(arguments.get("path").and_then(Value::as_str))
            .or_else(|error| Ok((503, error))),
        "cocoa_help" => http("GET", "/help", None),
        "cocoa_list_jobs" => http("GET", "/jobs", None),
        "cocoa_list_campaigns" => http("GET", "/campaigns", None),
        "cocoa_job" => http("GET", &format!("/jobs/{}", encoded_name(arguments)?), None),
        "cocoa_campaign" => http(
            "GET",
            &format!("/campaigns/{}", encoded_name(arguments)?),
            None,
        ),
        "cocoa_start" => {
            let experiment = arguments
                .get("experiment")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_start needs `experiment`".to_owned()))?;
            let parameters: BTreeMap<String, Value> = arguments
                .get("parameters")
                .and_then(Value::as_object)
                .map(|object| object.clone().into_iter().collect())
                .unwrap_or_default();
            let mail = arguments
                .get("mail")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let mut body = json!({ "parameters": parameters, "mail": mail });
            if let Some(target) = arguments.get("target_cluster") {
                body["target_cluster"] = target.clone();
            }
            http(
                "POST",
                &format!("/experiments/{}/runs", percent_encode(experiment)),
                Some(body.to_string()),
            )
        }
        "cocoa_send_mail" => {
            let experiment = arguments
                .get("experiment")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_send_mail needs `experiment`".to_owned()))?;
            let run_id = arguments
                .get("run_id")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_send_mail needs `run_id`".to_owned()))?;
            http(
                "POST",
                &format!(
                    "/experiments/{}/runs/{}/mail",
                    percent_encode(experiment),
                    percent_encode(run_id)
                ),
                // Empty, but there: a body is what makes the request a POST.
                Some(String::new()),
            )
        }
        "cocoa_cancel" => {
            let experiment = arguments
                .get("experiment")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_cancel needs `experiment`".to_owned()))?;
            let run_id = arguments
                .get("run_id")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_cancel needs `run_id`".to_owned()))?;
            http(
                "POST",
                &format!(
                    "/experiments/{}/runs/{}/cancel",
                    percent_encode(experiment),
                    percent_encode(run_id)
                ),
                // Empty, but there: a body is what makes the request a POST.
                Some(String::new()),
            )
        }
        "cocoa_lock_report" => {
            let experiment = arguments
                .get("experiment")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_lock_report needs `experiment`".to_owned()))?;
            let run_id = arguments
                .get("run_id")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_lock_report needs `run_id`".to_owned()))?;
            let locked = arguments.get("locked").and_then(Value::as_bool).ok_or((
                -32602,
                "cocoa_lock_report needs `locked`, true or false".to_owned(),
            ))?;
            http(
                "POST",
                &format!(
                    "/experiments/{}/runs/{}/report/lock",
                    percent_encode(experiment),
                    percent_encode(run_id)
                ),
                Some(json!({ "locked": locked }).to_string()),
            )
        }
        "cocoa_regenerate_report" => {
            let experiment = arguments.get("experiment").and_then(Value::as_str).ok_or((
                -32602,
                "cocoa_regenerate_report needs `experiment`".to_owned(),
            ))?;
            let run_id = arguments
                .get("run_id")
                .and_then(Value::as_str)
                .ok_or((-32602, "cocoa_regenerate_report needs `run_id`".to_owned()))?;
            let postprocess = arguments
                .get("postprocess")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let members = arguments
                .get("members")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            http(
                "POST",
                &format!(
                    "/experiments/{}/runs/{}/report",
                    percent_encode(experiment),
                    percent_encode(run_id)
                ),
                Some(json!({ "members": members, "postprocess": postprocess }).to_string()),
            )
        }
        other => return Err((-32602, format!("no such tool: {other}"))),
    };

    // A refused request is a tool result, not a protocol error: the agent is
    // the one who can act on the sentence inside it.
    let (status, body) = outcome.map_err(|error| (-32603, error))?;
    Ok(json!({
        "content": [{ "type": "text", "text": body }],
        "isError": status >= 400,
    }))
}

fn encoded_name(arguments: &Value) -> Result<String, (i64, String)> {
    arguments
        .get("name")
        .and_then(Value::as_str)
        .map(percent_encode)
        .ok_or((-32602, "this tool needs `name`".to_owned()))
}
