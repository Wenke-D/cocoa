//! The directory the requests are made from, which picks the workspace that
//! answers them (§43.4).

use std::sync::Mutex;

static OPENED: Mutex<Option<String>> = Mutex::new(None);

/// What `cocoa_open` last opened, else the working directory.
pub(crate) fn directory() -> Option<String> {
    let opened = OPENED.lock().ok().and_then(|opened| opened.clone());
    opened.or_else(|| {
        let working = std::env::current_dir().ok()?;
        Some(working.to_str()?.to_owned())
    })
}

pub(crate) fn work_in(directory: &str) {
    if let Ok(mut opened) = OPENED.lock() {
        *opened = Some(directory.to_owned());
    }
}
