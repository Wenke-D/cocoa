//! `cocoa_open` (§43.5): a directory open in a window of the user's cocoa,
//! and the one the later requests are for.

use serde_json::{Value, json};

use crate::directory::{directory, work_in};
use crate::launch::{answering, launch};
use crate::socket_client::http;

/// Opens `path`, or the directory requests are made from; starts cocoa first
/// when it does not answer.
pub(crate) fn open_directory(path: Option<&str>) -> Result<(u16, String), String> {
    let path = path
        .map(str::to_owned)
        .or_else(directory)
        .ok_or("there is no working directory to open; give `path`")?;
    // As an argument to the app it would resolve against another directory.
    if !path.starts_with('/') {
        return Err(format!("`{path}` is not an absolute path"));
    }
    if !answering() {
        launch(&path)?;
    }
    let (status, body) = http(
        "POST",
        "/workspaces",
        Some(json!({ "path": path }).to_string()),
    )?;
    if status < 400
        && let Ok(answer) = serde_json::from_str::<Value>(&body)
        && let Some(opened) = answer.get("directory").and_then(Value::as_str)
    {
        work_in(opened);
    }
    Ok((status, body))
}
