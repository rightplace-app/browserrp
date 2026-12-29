//! Pictures of notes: a part of a website as it looked when somebody wrote about it.
//!
//! The original is a WebP in the Browser's folder (`captures/`), on the computer that took it. Its row, with a small picture,
//! comes to everybody at once. That computer stores a sealed copy (`attachments.*` of RightPlace), and another one gets it when
//! somebody there enlarges the picture, whether or not the first one runs. When the note is deleted, the copy goes, and the file
//! on each computer that has it.
//!
//! - A computer stores only what was taken on it (`files_here.own`). The people of a shared Browser write the same rows, and a
//!   row alone must never make somebody's computer send a file.
//! - A file is deleted only for a row that says so (`removed_at`), never because a row is not there.
//! - `reference` holds the key of a stored copy. It is never in an answer, a log or an error.

use rp_applet_guest::{caller, uuid_v4, MethodError, OpError};
use serde_json::{json, Value};

use crate::db::{self, batch, now, query, DEVICE, NOTES};
use crate::store::locked;
use crate::{resource_id, text, Host, MethodResult};

/// Notes database 003. A deleted picture's row stays, without its small picture: the other computers learn from it.
pub const NOTES_SCHEMA: &str = "\
CREATE TABLE note_pictures (id TEXT PRIMARY KEY, note_id TEXT NOT NULL, entry_id TEXT NOT NULL, file TEXT NOT NULL, \
 bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, preview TEXT, created_at INTEGER NOT NULL, removed_at INTEGER);\
CREATE INDEX note_pictures_note ON note_pictures(note_id);\
CREATE TABLE stored_files (id TEXT PRIMARY KEY, file TEXT NOT NULL, reference TEXT NOT NULL, uploaded INTEGER NOT NULL DEFAULT 0, \
 created_at INTEGER NOT NULL);\
CREATE INDEX stored_files_file ON stored_files(file);";

/// Device database 002: the pictures this computer has or gets. `own`: taken here. `copy`: the stored copy it made. `code`: why it
/// could not go on at `at`.
pub const DEVICE_SCHEMA: &str = "\
CREATE TABLE files_here (file TEXT PRIMARY KEY, own INTEGER NOT NULL, copy TEXT, code TEXT, at INTEGER NOT NULL);";

/// The schedule in `applet.json` `crons`. It runs while something is left to do.
const SCHEDULE: &str = "pictures";
const MOST_PREVIEW: usize = 56 * 1024;
/// Small pictures in one answer; the newest have them.
const MOST_PREVIEWS: usize = 4 * 1024 * 1024;
const MOST_EDGE: i64 = 20_000;
/// After a refusal that may pass.
const AGAIN_MS: i64 = 60_000;
/// Our own row, whose note was never written.
const ABANDONED_MS: i64 = 24 * 60 * 60 * 1000;

const NOT_SYNCED: &str = "attachments_not_synced";
const READ_ONLY: &str = "resource_read_only";

fn code_of(error: &OpError) -> String {
    let said = format!("{} {}", error.code, error.message);
    said.split(|c: char| !(c.is_ascii_lowercase() || c == '_'))
        .find(|word| word.starts_with("attachments_") || *word == READ_ONLY)
        .unwrap_or(NOT_SYNCED) // A RightPlace without these operations stores nothing.
        .to_owned()
}

fn attachments(ctx: Host, op: &str, params: Value) -> Result<Value, String> {
    ctx.op(&format!("attachments.{op}"), params).map_err(|error| code_of(&error))
}

/// `captures/<name>`: one level, no way out of the Browser's folder.
fn checked(file: &str) -> Result<&str, MethodError> {
    match file.strip_prefix("captures/") {
        Some(name) if !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', '\0']) && file.len() <= 200 => Ok(file),
        _ => Err(MethodError::invalid("a picture is a file of this Browser's captures folder")),
    }
}

/// Where `file` is on this computer.
fn path_of(ctx: Host, resource: &str, file: &str) -> Result<String, MethodError> {
    let config = ctx.op("resource.getConfig", json!({ "resourceId": resource }))?;
    let missing = || MethodError::coded("not_saved", "This Browser has no folder on this computer.");
    let folder = config["folderPath"].as_str().filter(|folder| !folder.is_empty()).ok_or_else(missing)?;
    let path = ctx.op("project.resolvePath", json!({ "path": format!("{folder}/{}", checked(file)?) }))?;
    path.as_str().map(str::to_owned).ok_or_else(missing)
}

fn is_here(ctx: Host, resource: &str, file: &str) -> Result<bool, MethodError> {
    Ok(ctx.op("project.exists", json!({ "path": path_of(ctx, resource, file)? }))? == json!(true))
}

fn device_write(ctx: Host, sql: &str, params: Value) -> Result<(), MethodError> {
    batch(ctx, DEVICE, &[(sql, params)])
}

fn forget(ctx: Host, file: &str) -> Result<(), MethodError> {
    device_write(ctx, "DELETE FROM files_here WHERE file = ?1", json!([file]))
}

fn rest(ctx: Host, file: &str, code: &str) -> Result<(), MethodError> {
    device_write(ctx, "UPDATE files_here SET code = ?2, at = ?3 WHERE file = ?1", json!([file, code, now()]))
}

fn go_on(ctx: Host) {
    let _ = ctx.op("cron.registerMethod", json!({ "id": SCHEDULE }));
}

/// A picture that goes with a note or a reply, from `params.picture`. Its row is written in the batch of the text.
pub struct Taken {
    file: String,
    bytes: i64,
    width: i64,
    height: i64,
    preview: Option<String>,
}

pub fn taken(ctx: Host, resource: &str, params: &Value) -> Result<Option<Taken>, MethodError> {
    let given = &params["picture"];
    if given.is_null() {
        return Ok(None);
    }
    let file = checked(given["file"].as_str().unwrap_or_default())?;
    let edge = |key: &str| given[key].as_i64().filter(|n| (1..=MOST_EDGE).contains(n)).ok_or_else(|| MethodError::invalid("a picture has a width and a height"));
    let preview = match given["preview"].as_str() {
        None => None,
        Some(small) if small.len() <= MOST_PREVIEW && is_small_picture(small) => Some(small.to_owned()),
        Some(_) => return Err(MethodError::invalid("preview is not a small picture")),
    };
    let (width, height) = (edge("width")?, edge("height")?);
    if !is_here(ctx, resource, file)? {
        return Err(MethodError::coded("picture_gone", "This picture is not on this computer any more."));
    }
    let stat = ctx.op("project.stat", json!({ "path": path_of(ctx, resource, file)? }))?;
    let bytes = stat["size"].as_f64().unwrap_or_default() as i64;
    // Known here first: a crash before the note leaves a row that names nothing, never a picture nobody stores.
    device_write(ctx, "INSERT INTO files_here (file, own, at) VALUES (?1, 1, ?2) ON CONFLICT (file) DO UPDATE SET own = 1, code = NULL", json!([file, now()]))?;
    Ok(Some(Taken { file: file.to_owned(), bytes, width, height, preview }))
}

fn is_small_picture(address: &str) -> bool {
    ["data:image/webp;base64,", "data:image/jpeg;base64,", "data:image/png;base64,"]
        .iter()
        .find_map(|start| address.strip_prefix(start))
        .is_some_and(|data| !data.is_empty() && data.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')))
}

impl Taken {
    /// `entry`: the note itself, or its reply.
    pub fn row(&self, note: &str, entry: &str) -> (&'static str, Value) {
        (
            "INSERT INTO note_pictures (id, note_id, entry_id, file, bytes, width, height, preview, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            json!([uuid_v4(), note, entry, self.file, self.bytes, self.width, self.height, self.preview, now()]),
        )
    }
}

/// The text with a picture is written: the picture goes on from here with no page open.
pub fn added(ctx: Host, taken: Option<&Taken>) {
    if taken.is_some() {
        go_on(ctx);
    }
}

/// The pictures of these notes and their replies, by the text they go with. An agent gets no small pictures: it would read
/// their letters. `getPicture` gives it a file.
pub fn of_notes(ctx: Host, notes: &[&Value]) -> Result<Vec<(Value, Value)>, MethodError> {
    let rows = query(
        ctx,
        NOTES,
        "SELECT * FROM note_pictures WHERE removed_at IS NULL AND note_id IN (SELECT value FROM json_each(?1)) ORDER BY created_at DESC, id",
        json!([json!(notes).to_string()]),
    )?;
    let reads = caller().is_some_and(|who| who.kind == "agent" && who.via != "ui");
    let mut room = if reads { 0 } else { MOST_PREVIEWS };
    let mut shown: Vec<(Value, Value)> = rows
        .into_iter()
        .map(|row| {
            // Anybody who may write here wrote it: only a picture is one.
            let small = row["preview"].as_str().filter(|small| small.len() <= room.min(MOST_PREVIEW) && is_small_picture(small)).map(str::to_owned);
            room -= small.as_ref().map_or(0, String::len);
            (row["entry_id"].clone(), json!({ "id": row["id"], "width": row["width"], "height": row["height"], "bytes": row["bytes"], "preview": small }))
        })
        .collect();
    shown.reverse();
    Ok(shown)
}

/// What deletes the pictures of a note, or of one reply, for everybody.
pub fn removal(id: &str) -> (&'static str, Value) {
    ("UPDATE note_pictures SET removed_at = ?2, preview = NULL WHERE (note_id = ?1 OR entry_id = ?1) AND removed_at IS NULL", json!([id, now()]))
}

pub fn removed(ctx: Host) {
    go_on(ctx);
}

/// A picture that was taken and goes with no note: the person took another, or left.
pub fn discard_picture(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let file = checked(text(&params, "file").unwrap_or_default())?;
    db::open(ctx)?;
    // Only one RightPlace took for a note, and only while no note has it.
    let named = query(ctx, NOTES, "SELECT id FROM note_pictures WHERE file = ?1", json!([file]))?;
    if !file.starts_with("captures/note-") || !named.is_empty() {
        return Ok(json!({ "deleted": false }));
    }
    if is_here(ctx, resource, file)? {
        ctx.op("project.delete", json!({ "path": path_of(ctx, resource, file)? }))?;
    }
    forget(ctx, file)?;
    Ok(json!({ "deleted": true }))
}

/// The original of a picture, for somebody who enlarges it: `state` is `here`, `coming` (ask again), `waiting` (its computer has
/// not stored it yet) or `failed` with a `reason`.
pub fn get_picture(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let id = text(&params, "id").ok_or_else(|| MethodError::invalid("id is required"))?;
    db::open(ctx)?;
    let rows = query(ctx, NOTES, "SELECT file FROM note_pictures WHERE id = ?1 AND removed_at IS NULL", json!([id]))?;
    let file = rows.first().and_then(|row| row["file"].as_str()).ok_or_else(|| MethodError::coded("picture_gone", "This picture is not there any more."))?;
    checked(file)?;
    let answer = |state: &str| json!({ "state": state, "file": file });
    if is_here(ctx, resource, file)? {
        let mut found = answer("here");
        found["path"] = json!(path_of(ctx, resource, file)?);
        return Ok(found);
    }
    let failed = |code: &str| {
        let mut failed = answer("failed");
        failed["reason"] = json!(match code {
            NOT_SYNCED => "Sync is off for this Browser on this computer.",
            "attachments_corrupt" => "The stored copy of this picture cannot be read.",
            _ => "The picture could not be fetched. Try again later.",
        });
        failed
    };
    let copies = query(ctx, NOTES, "SELECT reference FROM stored_files WHERE file = ?1 AND uploaded = 1 ORDER BY id LIMIT 1", json!([file]))?;
    let Some(reference) = copies.first().map(|row| row["reference"].clone()) else { return Ok(answer("waiting")) };
    // Known here before it comes, so that it goes again with its note.
    device_write(ctx, "INSERT OR IGNORE INTO files_here (file, own, at) VALUES (?1, 0, ?2)", json!([file, now()]))?;
    let mut status = match attachments(ctx, "status", json!({ "reference": reference })) {
        Ok(status) => status,
        Err(code) => return Ok(failed(&code)),
    };
    if !matches!(status["state"].as_str(), Some("queued" | "downloading")) {
        status = match attachments(ctx, "download", json!({ "reference": reference, "file": file })) {
            Ok(status) => status,
            Err(code) if code == "attachments_destination_exists" => return Ok(answer("coming")),
            Err(code) => return Ok(failed(&code)),
        };
    }
    if status["state"] == "failed" {
        return Ok(failed(status["code"].as_str().unwrap_or_default()));
    }
    let mut coming = answer("coming");
    coming["bytesDone"] = status["bytesDone"].clone();
    coming["bytesTotal"] = status["bytesTotal"].clone();
    Ok(coming)
}

/// Whether to come back soon for a file.
enum Next {
    Settled,
    Later,
    /// Nothing can be stored now: this Browser does not sync.
    Stop,
}

fn after(ctx: Host, file: &str, code: &str) -> Result<Next, MethodError> {
    match code {
        NOT_SYNCED => Ok(Next::Stop),
        // What this person had to send stays here, for the day they may write again.
        READ_ONLY => Ok(Next::Settled),
        _ => {
            rest(ctx, file, code)?;
            Ok(Next::Later)
        }
    }
}

/// The copy first, then its row. One of the sync this Browser had before is not there any more.
fn drop_copy(ctx: Host, id: &Value, reference: &Value) -> Result<(), String> {
    match attachments(ctx, "remove", json!({ "reference": reference })) {
        Ok(_) => {}
        Err(code) if matches!(code.as_str(), "attachments_other_database" | "attachments_not_found" | "attachments_reference_invalid") => {}
        Err(code) => return Err(code),
    }
    batch(ctx, NOTES, &[("DELETE FROM stored_files WHERE id = ?1", json!([id]))]).map_err(|_| READ_ONLY.to_owned())
}

fn one_file(ctx: Host, resource: &str, here: &Value) -> Result<Next, MethodError> {
    let file = here["file"].as_str().unwrap_or_default();
    if !here["code"].is_null() && now() - here["at"].as_i64().unwrap_or(0) < AGAIN_MS {
        return Ok(Next::Later);
    }
    let rows = query(ctx, NOTES, "SELECT removed_at FROM note_pictures WHERE file = ?1 ORDER BY removed_at IS NOT NULL LIMIT 1", json!([file]))?;
    let Some(row) = rows.first() else {
        if now() - here["at"].as_i64().unwrap_or(0) > ABANDONED_MS {
            forget(ctx, file)?;
        }
        return Ok(Next::Settled);
    };
    let copies = query(ctx, NOTES, "SELECT id, reference, uploaded FROM stored_files WHERE file = ?1 ORDER BY uploaded DESC, id", json!([file]))?;
    if !row["removed_at"].is_null() {
        if is_here(ctx, resource, file)? && ctx.op("project.delete", json!({ "path": path_of(ctx, resource, file)? })).is_err() {
            return after(ctx, file, "in_use");
        }
        for copy in &copies {
            if let Err(code) = drop_copy(ctx, &copy["id"], &copy["reference"]) {
                return after(ctx, file, &code);
            }
        }
        forget(ctx, file)?;
        return Ok(Next::Settled);
    }
    if here["own"] != 1 || copies.first().is_some_and(|copy| copy["uploaded"] == 1) {
        return Ok(Next::Settled);
    }
    if !is_here(ctx, resource, file)? {
        // Its person deleted it, or moved it: there is nothing to store.
        forget(ctx, file)?;
        return Ok(Next::Settled);
    }
    let (id, reference) = match copies.iter().find(|copy| copy["id"] == here["copy"]) {
        Some(copy) => (copy["id"].clone(), copy["reference"].clone()),
        None => match attachments(ctx, "prepare", json!({ "file": file })) {
            Ok(made) => {
                let id = json!(uuid_v4());
                // Named here and in the row before a byte is sent: a copy is never without somebody who can delete it.
                device_write(ctx, "UPDATE files_here SET copy = ?2 WHERE file = ?1", json!([file, id]))?;
                let row = json!([id, file, made["reference"], now()]);
                batch(ctx, NOTES, &[("INSERT INTO stored_files (id, file, reference, created_at) VALUES (?1, ?2, ?3, ?4)", row)])?;
                (id, made["reference"].clone())
            }
            Err(code) => return after(ctx, file, &code),
        },
    };
    let status = match attachments(ctx, "status", json!({ "reference": reference })) {
        // Nothing is remembered over a restart, and what was sent is kept: the same call goes on.
        Ok(status) if !matches!(status["state"].as_str(), Some("done" | "queued" | "uploading")) => {
            let stale = matches!(status["code"].as_str(), Some("attachments_file_changed" | "attachments_other_database"));
            if stale { Err("attachments_other_database".to_owned()) } else { attachments(ctx, "upload", json!({ "reference": reference, "file": file })) }
        }
        other => other,
    };
    match status {
        Ok(status) if status["state"] == "done" => {
            batch(ctx, NOTES, &[("UPDATE stored_files SET uploaded = 1 WHERE id = ?1", json!([id]))])?;
            device_write(ctx, "UPDATE files_here SET code = NULL WHERE file = ?1", json!([file]))?;
            Ok(Next::Settled)
        }
        Ok(_) => Ok(Next::Later),
        // Sync was started over, or the file is another one now: it is stored anew in the next pass.
        Err(code) if code == "attachments_other_database" => match drop_copy(ctx, &id, &reference) {
            Ok(()) => Ok(Next::Later),
            Err(code) => after(ctx, file, &code),
        },
        Err(code) => after(ctx, file, &code),
    }
}

/// One pass over what this computer has to do. Whether something is left that a later pass can do.
fn pass(ctx: Host, resource: &str) -> Result<bool, MethodError> {
    let mut left = false;
    for here in query(ctx, DEVICE, "SELECT * FROM files_here ORDER BY at, file", json!([]))? {
        match one_file(ctx, resource, &here) {
            Ok(Next::Settled) => {}
            Ok(Next::Later) => left = true,
            // Sync may still be starting. A Browser without it has nowhere to send to.
            Ok(Next::Stop) => return Ok(ctx.op("resourceSync.status", json!({})).is_ok_and(|status| status["enabled"] == true)),
            Err(error) if error.message.contains(READ_ONLY) => {}
            Err(error) => return Err(error),
        }
    }
    // Copies of deleted pictures, whichever computer stored them: it may never run again.
    let gone = "SELECT s.id, s.reference FROM stored_files s WHERE EXISTS (SELECT 1 FROM note_pictures p WHERE p.file = s.file AND p.removed_at IS NOT NULL)";
    for copy in query(ctx, NOTES, gone, json!([]))? {
        match drop_copy(ctx, &copy["id"], &copy["reference"]) {
            Ok(()) => {}
            Err(code) if matches!(code.as_str(), NOT_SYNCED | READ_ONLY) => break,
            Err(_) => left = true,
        }
    }
    Ok(left)
}

/// Run by RightPlace while something is left to do, and by the page when rows came from another computer.
pub fn carry_pictures(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    db::open(ctx)?;
    let run = || locked(ctx, &format!("pictures:{resource}"), || pass(ctx, resource));
    let mut left = run()?;
    match (left, text(&params, "scheduleRef")) {
        (false, Some(schedule)) => {
            let _ = ctx.op("cron.unregisterMethod", json!({ "scheduleRef": schedule }));
            // A picture that was added between the pass and the stop found the schedule running.
            left = run()?;
            if left {
                go_on(ctx);
            }
        }
        (true, None) => go_on(ctx),
        _ => {}
    }
    Ok(json!({ "left": left }))
}

#[cfg(test)]
#[path = "tests_pictures.rs"]
mod tests;
