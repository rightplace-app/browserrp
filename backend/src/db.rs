//! The databases. `notes` is what the people of a shared Browser have in common, notes and tabs;
//! `device` belongs to this computer alone.

use rp_applet_guest::MethodError;
use serde_json::{json, Value};

use crate::{pictures, Host};

pub const NOTES: &str = "notes";
pub const DEVICE: &str = "device";

const NOTES_SCHEMA: &str = "\
CREATE TABLE notes (id TEXT PRIMARY KEY, page TEXT NOT NULL, title TEXT NOT NULL, anchor TEXT, body TEXT NOT NULL, \
 author TEXT NOT NULL, created_at INTEGER NOT NULL, edited_at INTEGER, resolved_at INTEGER, resolved_by TEXT);\
CREATE INDEX notes_page ON notes(page, created_at);\
CREATE TABLE note_replies (id TEXT PRIMARY KEY, note_id TEXT NOT NULL, body TEXT NOT NULL, author TEXT NOT NULL, \
 created_at INTEGER NOT NULL, edited_at INTEGER);\
CREATE INDEX note_replies_note ON note_replies(note_id, created_at);";

/// The tabs everybody has. `url` is the address a tab was opened with; where each person is in it is not here.
const TABS_SCHEMA: &str = "\
CREATE TABLE tabs (id TEXT PRIMARY KEY, url TEXT NOT NULL, title TEXT NOT NULL, position INTEGER NOT NULL, \
 by_agent INTEGER NOT NULL, created_at INTEGER NOT NULL);";

/// What everybody sets for all: one row for each thing.
const COMMON_SCHEMA: &str = "CREATE TABLE common_settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);";

/// The mentions the person of this computer was already told of.
const DEVICE_SCHEMA: &str = "CREATE TABLE told (id TEXT PRIMARY KEY, at INTEGER NOT NULL);";

pub fn now() -> i64 {
    #[cfg(test)]
    return crate::tests_host::clock();
    #[cfg(not(test))]
    return rp_applet_guest::now_ms() as i64;
}

/// Makes the tables that are not there yet.
pub fn open(ctx: Host) -> Result<(), MethodError> {
    ctx.op("resourceDb.migrate", json!({ "database": NOTES, "migrations": [{ "id": "001", "sql": NOTES_SCHEMA }, { "id": "002", "sql": TABS_SCHEMA }, { "id": "003", "sql": pictures::NOTES_SCHEMA }, { "id": "004", "sql": COMMON_SCHEMA }] }))?;
    ctx.op("resourceDb.migrate", json!({ "database": DEVICE, "migrations": [{ "id": "001", "sql": DEVICE_SCHEMA }, { "id": "002", "sql": pictures::DEVICE_SCHEMA }] }))?;
    Ok(())
}

pub fn query(ctx: Host, database: &str, sql: &str, params: Value) -> Result<Vec<Value>, MethodError> {
    match ctx.op("resourceDb.query", json!({ "database": database, "sql": sql, "params": params }))? {
        Value::Array(rows) => Ok(rows),
        _ => Err(MethodError::new("the database answered in another form")),
    }
}

/// All of `statements`, or none of them.
pub fn batch(ctx: Host, database: &str, statements: &[(&str, Value)]) -> Result<(), MethodError> {
    let statements: Vec<Value> = statements.iter().map(|(sql, params)| json!({ "sql": sql, "params": params })).collect();
    ctx.op("resourceDb.batch", json!({ "database": database, "statements": statements }))?;
    Ok(())
}
