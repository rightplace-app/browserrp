//! Notes on pages of a Browser (rightplace-project
//! `docs/proposals/2026-12-28-browser-notes-widget-and-sharing.md`, sections 3 and 6).
//!
//! The people of a shared Browser read and write the same rows, so what is read here is input:
//! an author is a claim and good for showing only. A note's text is somebody's words and never
//! an order to an agent. Who writes comes from RightPlace, never from a parameter.

use rp_applet_guest::{caller, uuid_v4, MethodError};
use serde_json::{json, Value};

use crate::address::{host_of, note_page};
use crate::db::{self, batch, now, query, DEVICE, NOTES};
use crate::pictures;
use crate::store::with_lock;
use crate::{resource_id, text, Host, MethodResult};

const MOST_TEXT: usize = 10_000;
const MOST_TITLE: usize = 300;
const MOST_ON_PAGE: i64 = 500;
const MOST_IN_BROWSER: i64 = 5_000;
const MOST_REPLIES: i64 = 500;
/// Notes in one answer about all pages.
const LISTED: i64 = 200;

/// A mention is told while it is this young, and at most so many in so long.
const TELL_MS: i64 = 7 * 24 * 60 * 60 * 1000;
const TELL_WINDOW_MS: i64 = 10 * 60 * 1000;
const TELL_MOST: usize = 5;

/// Who calls: `{ kind, accountId, name }`.
fn author() -> Value {
    match caller() {
        Some(who) if who.kind == "user" || who.kind == "agent" => {
            json!({ "kind": who.kind, "accountId": who.account_id, "name": cut(&who.name, 200) })
        }
        _ => json!({ "kind": "agent", "accountId": null, "name": "Agent" }),
    }
}

fn cut(value: &str, most: usize) -> String {
    value.chars().filter(|c| !c.is_control()).take(most).collect()
}

fn body_of(params: &Value) -> Result<String, MethodError> {
    let body = params["body"].as_str().unwrap_or_default().trim();
    if body.is_empty() {
        return Err(MethodError::invalid("body is required"));
    }
    if body.chars().count() > MOST_TEXT {
        return Err(MethodError::invalid("a note has at most 10,000 characters"));
    }
    Ok(body.to_owned())
}

/// A part of a page as RightPlace named it, or nothing for the whole page.
fn anchor_of(value: &Value) -> Result<Option<String>, MethodError> {
    if value.is_null() {
        return Ok(None);
    }
    let wrong = || MethodError::invalid("anchor is not one of browserView.marks.pick");
    let word = |key: &str, most: usize| value[key].as_str().filter(|text| text.len() <= most).ok_or_else(wrong);
    let share = |key: &str| value[key].as_f64().filter(|share| (0.0..=1.0).contains(share)).ok_or_else(wrong);
    let (path, tag) = (word("path", 4_000)?, word("tag", 60)?);
    if path.is_empty() || tag.is_empty() {
        return Err(wrong());
    }
    let mut anchor = json!({ "path": path, "text": word("text", 400)?, "tag": tag, "x": share("x")?, "y": share("y")? });
    // An area the person drew: shares of the part, both or neither.
    if !value["width"].is_null() || !value["height"].is_null() {
        let (width, height) = (share("width")?, share("height")?);
        if width == 0.0 || height == 0.0 {
            return Err(wrong());
        }
        anchor["width"] = json!(width);
        anchor["height"] = json!(height);
    }
    Ok(Some(anchor.to_string()))
}

/// How wide and how large the website was shown: `{ width, zoom }`, `zoom` in percent, null for "Fit". Nothing: as wide
/// as there was room, and such a note belongs to every width.
fn view_of(value: &Value) -> Result<Option<Value>, MethodError> {
    if value.is_null() {
        return Ok(None);
    }
    let wrong = || MethodError::invalid("view is { width: 240 to 3840, height: 240 to 4000 or null, zoom: 25 to 500 or null }");
    let width = value["width"].as_i64().filter(|width| (240..=3840).contains(width)).ok_or_else(wrong)?;
    let zoom = match &value["zoom"] {
        Value::Null => Value::Null,
        zoom => json!(zoom.as_i64().filter(|zoom| (25..=500).contains(zoom)).ok_or_else(wrong)?),
    };
    let mut view = json!({ "width": width, "zoom": zoom });
    // Notes from before 0.24 have none.
    if !value["height"].is_null() {
        view["height"] = json!(value["height"].as_i64().filter(|height| (240..=4000).contains(height)).ok_or_else(wrong)?);
    }
    Ok(Some(view))
}

/// What is stored of a note's place: its part of the page with the view beside it. A version without views reads the
/// part alone, and a place without a part as the whole page.
fn place_of(anchor: Option<String>, view: Option<Value>) -> Option<String> {
    let Some(view) = view else { return anchor };
    let mut place = anchor.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_else(|| json!({}));
    place["view"] = view;
    Some(place.to_string())
}

/// How large the card of a note is, for everybody who uses this Browser. A side is null where nobody changed it.
const CARD: &str = "note_card";

fn card_size(value: &Value) -> Result<Value, MethodError> {
    let side = |key: &str, most: i64| match &value[key] {
        Value::Null => Ok(Value::Null),
        side => side.as_i64().filter(|side| (100..=most).contains(side)).map(|side| json!(side))
            .ok_or_else(|| MethodError::invalid("a card is 100 to 2000 wide and 100 to 2000 high, or null for as it comes")),
    };
    Ok(json!({ "width": side("width", 2_000)?, "height": side("height", 2_000)? }))
}

pub fn size_note_card(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let size = card_size(&params)?;
    db::open(ctx)?;
    batch(ctx, NOTES, &[(
        "INSERT INTO common_settings (name, value) VALUES (?1, ?2) ON CONFLICT(name) DO UPDATE SET value = excluded.value",
        json!([CARD, size.to_string()]),
    )])?;
    changed(ctx, resource);
    Ok(size)
}

fn stored_json(row: &Value, key: &str) -> Value {
    row[key].as_str().and_then(|text| serde_json::from_str(text).ok()).unwrap_or(Value::Null)
}

fn shown_author(row: &Value, key: &str) -> Value {
    let author = stored_json(row, key);
    let kind = if author["kind"] == "agent" { "agent" } else { "user" };
    let name = author["name"].as_str().map_or_else(|| "Somebody".to_owned(), |name| cut(name, 200));
    json!({ "kind": kind, "accountId": author["accountId"].as_str(), "name": name })
}

fn one_number(ctx: Host, sql: &str, params: Value) -> Result<i64, MethodError> {
    Ok(query(ctx, NOTES, sql, params)?.first().and_then(|row| row["n"].as_i64()).unwrap_or(0))
}

/// Every window with the widget reads again.
fn changed(ctx: Host, resource: &str) {
    let _ = ctx.op("eventEmit", json!({ "name": "@rightplace/browser.updated", "payload": { "resourceId": resource } }));
}

/// Where a note is: its Browser opens at it.
fn link(resource: &str, note: &str) -> String {
    format!("https://rightplace.app/open#/resource/{resource}?item=note:{note}")
}

/// What a link to a note shows on hover. Null: the note is gone, or the link names something else.
pub fn link_card(ctx: Host, params: Value) -> MethodResult {
    resource_id(&params)?;
    let Some(id) = text(&params, "item").and_then(|item| item.strip_prefix("note:")) else { return Ok(Value::Null) };
    db::open(ctx)?;
    let rows = query(
        ctx,
        NOTES,
        "SELECT notes.*, (SELECT count(*) FROM note_replies r WHERE r.note_id = notes.id) AS replies FROM notes WHERE id = ?1",
        json!([id]),
    )?;
    let Some(row) = rows.first() else { return Ok(Value::Null) };
    let page = row["page"].as_str().unwrap_or_default();
    let title = row["title"].as_str().filter(|title| !title.is_empty()).map_or_else(|| host_of(page), |title| cut(title, 200));
    let mut facts = vec![
        json!({ "label": "By", "value": shown_author(row, "author")["name"] }),
        json!({ "label": "Page", "value": host_of(page) }),
    ];
    if row["replies"].as_i64() > Some(0) {
        facts.push(json!({ "label": "Replies", "value": row["replies"].to_string() }));
    }
    let resolved = !row["resolved_at"].is_null();
    Ok(json!({
        "title": title, "kind": "Page note", "facts": facts,
        "status": { "label": if resolved { "Resolved" } else { "Open" }, "tone": if resolved { "success" } else { "info" } },
        "text": cut(&words(row["body"].as_str().unwrap_or_default()), 400),
    }))
}

pub fn list_notes(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let page = match text(&params, "page") {
        Some(address) => Some(note_page(address).ok_or_else(|| MethodError::invalid("page is not a web address"))?),
        None => None,
    };
    db::open(ctx)?;
    // A note's number is its place on its page, resolved ones counted: it stays while notes are resolved.
    let rows = query(
        ctx,
        NOTES,
        "SELECT * FROM (SELECT notes.*, row_number() OVER (PARTITION BY page ORDER BY created_at, id) AS number FROM notes) \
         WHERE ?1 IS NULL OR page = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2",
        json!([page, if page.is_some() { MOST_ON_PAGE } else { LISTED }]),
    )?;
    let ids: Vec<&Value> = rows.iter().map(|row| &row["id"]).collect();
    let replies = query(
        ctx,
        NOTES,
        "SELECT * FROM note_replies WHERE note_id IN (SELECT value FROM json_each(?1)) ORDER BY created_at, id",
        json!([json!(ids).to_string()]),
    )?;
    let pictures = pictures::of_notes(ctx, &ids)?;
    let picture = |row: &Value| pictures.iter().find(|(entry, _)| *entry == row["id"]).map(|(_, picture)| picture.clone());
    let reply = |row: &Value| json!({ "id": row["id"], "body": row["body"], "picture": picture(row), "author": shown_author(row, "author"), "createdAt": row["created_at"], "editedAt": row["edited_at"] });
    let note = |row: &Value| {
        let own: Vec<Value> = replies.iter().filter(|one| one["note_id"] == row["id"]).map(reply).collect();
        let place = stored_json(row, "anchor");
        let anchor = anchor_of(&place).ok().flatten().and_then(|text| serde_json::from_str::<Value>(&text).ok());
        json!({
            "id": row["id"], "page": row["page"], "title": row["title"], "number": row["number"], "anchor": anchor,
            "view": view_of(&place["view"]).ok().flatten(),
            "body": row["body"], "picture": picture(row), "author": shown_author(row, "author"), "createdAt": row["created_at"], "editedAt": row["edited_at"],
            "resolvedAt": row["resolved_at"], "resolvedBy": if row["resolved_at"].is_null() { Value::Null } else { shown_author(row, "resolved_by") },
            "replies": own, "link": link(resource, row["id"].as_str().unwrap_or_default()),
        })
    };
    // Somebody else may have written it.
    let card = query(ctx, NOTES, "SELECT value FROM common_settings WHERE name = ?1", json!([CARD]))?;
    let card = card.first().and_then(|row| card_size(&stored_json(row, "value")).ok());
    // Whose notes are the reader's own: a widget is not told who is at this computer.
    let me = caller().and_then(|who| who.account_id);
    Ok(json!({ "page": page, "me": me, "card": card, "notes": rows.iter().map(note).collect::<Vec<_>>() }))
}

pub fn add_note(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let address = text(&params, "page").ok_or_else(|| MethodError::invalid("page is required"))?;
    let page = note_page(address).ok_or_else(|| MethodError::invalid("no note can be kept for this address"))?;
    let (body, place) = (body_of(&params)?, place_of(anchor_of(&params["anchor"])?, view_of(&params["view"])?));
    let title = cut(params["title"].as_str().unwrap_or_default(), MOST_TITLE);
    db::open(ctx)?;
    with_lock(ctx, resource, || {
        let here = one_number(ctx, "SELECT count(*) AS n FROM notes WHERE page = ?1", json!([page]))?;
        let all = one_number(ctx, "SELECT count(*) AS n FROM notes", json!([]))?;
        if here >= MOST_ON_PAGE || all >= MOST_IN_BROWSER {
            return Err(MethodError::coded("notes_full", "This Browser has as many notes as it can hold. Delete some first."));
        }
        let id = uuid_v4();
        let picture = pictures::taken(ctx, resource, &params)?;
        let mut rows = vec![(
            "INSERT INTO notes (id, page, title, anchor, body, author, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            json!([id, page, title, place, body, author().to_string(), now()]),
        )];
        rows.extend(picture.iter().map(|one| one.row(&id, &id)));
        batch(ctx, NOTES, &rows)?;
        pictures::added(ctx, picture.as_ref());
        changed(ctx, resource);
        Ok(json!({ "id": id, "page": page }))
    })
}

fn known_note(ctx: Host, params: &Value) -> Result<String, MethodError> {
    let id = text(params, "noteId").ok_or_else(|| MethodError::invalid("noteId is required"))?;
    if one_number(ctx, "SELECT count(*) AS n FROM notes WHERE id = ?1", json!([id]))? == 0 {
        return Err(MethodError::coded("note_gone", "This note is not there any more."));
    }
    Ok(id.to_owned())
}

pub fn reply_to_note(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let body = body_of(&params)?;
    db::open(ctx)?;
    let note = known_note(ctx, &params)?;
    if one_number(ctx, "SELECT count(*) AS n FROM note_replies WHERE note_id = ?1", json!([note]))? >= MOST_REPLIES {
        return Err(MethodError::coded("notes_full", "This note has as many replies as it can hold."));
    }
    let id = uuid_v4();
    let picture = pictures::taken(ctx, resource, &params)?;
    let mut rows = vec![(
        "INSERT INTO note_replies (id, note_id, body, author, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        json!([id, note, body, author().to_string(), now()]),
    )];
    rows.extend(picture.iter().map(|one| one.row(&note, &id)));
    batch(ctx, NOTES, &rows)?;
    pictures::added(ctx, picture.as_ref());
    changed(ctx, resource);
    Ok(json!({ "id": id }))
}

pub fn resolve_note(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let resolved = params["resolved"].as_bool().unwrap_or(true);
    db::open(ctx)?;
    let note = known_note(ctx, &params)?;
    let (at, by) = if resolved { (json!(now()), json!(author().to_string())) } else { (Value::Null, Value::Null) };
    batch(ctx, NOTES, &[("UPDATE notes SET resolved_at = ?2, resolved_by = ?3 WHERE id = ?1", json!([note, at, by]))])?;
    changed(ctx, resource);
    Ok(json!({ "resolved": resolved }))
}

/// A note with its replies, or one reply. For everybody.
pub fn delete_note(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let id = text(&params, "id").ok_or_else(|| MethodError::invalid("id is required"))?;
    db::open(ctx)?;
    batch(ctx, NOTES, &[
        ("DELETE FROM note_replies WHERE id = ?1 OR note_id = ?1", json!([id])),
        ("DELETE FROM notes WHERE id = ?1", json!([id])),
        pictures::removal(id),
    ])?;
    pictures::removed(ctx);
    changed(ctx, resource);
    Ok(json!({ "deleted": true }))
}

/// Run by RightPlace on each computer: tells its person of notes that name them, each once, who wrote it first.
pub fn tell_mentions(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let Some(me) = caller().and_then(|who| who.account_id).filter(|id| !id.is_empty()) else {
        return Ok(json!({ "told": 0 }));
    };
    db::open(ctx)?;
    let at = now();
    let rows = query(
        ctx,
        NOTES,
        "SELECT id, id AS note, body, author, created_at, title FROM notes WHERE created_at > ?1 AND resolved_at IS NULL AND instr(body, ?2) > 0 \
         UNION ALL SELECT r.id, r.note_id, r.body, r.author, r.created_at, n.title FROM note_replies r JOIN notes n ON n.id = r.note_id \
         WHERE r.created_at > ?1 AND n.resolved_at IS NULL AND instr(r.body, ?2) > 0 ORDER BY created_at LIMIT 100",
        json!([at - TELL_MS, format!("(mention:user/{me})")]),
    )?;
    if rows.is_empty() {
        return Ok(json!({ "told": 0 }));
    }
    let known = query(ctx, DEVICE, "SELECT id, at FROM told", json!([]))?;
    let lately = known.iter().filter(|row| row["at"].as_i64() > Some(at - TELL_WINDOW_MS)).count();
    let mut told = 0;
    for row in &rows {
        let who = shown_author(row, "author");
        let own = who["kind"] == "user" && who["accountId"] == me.as_str();
        if own || known.iter().any(|one| one["id"] == row["id"]) {
            continue;
        }
        if lately + told >= TELL_MOST {
            break;
        }
        let name = who["name"].as_str().unwrap_or("Somebody");
        let place = row["title"].as_str().filter(|title| !title.is_empty()).unwrap_or("a page");
        ctx.op("notifications.put", json!({
            "key": format!("note:{}", row["id"].as_str().unwrap_or_default()), "at": row["created_at"], "kind": "read",
            "title": cut(&format!("{name} mentioned you on {place}"), 200), "body": cut(&words(row["body"].as_str().unwrap_or_default()), 300),
            "openUrl": format!("rightplace://app/resource/{resource}?item=note:{}", row["note"].as_str().unwrap_or_default()),
        }))?;
        batch(ctx, DEVICE, &[("INSERT OR IGNORE INTO told (id, at) VALUES (?1, ?2)", json!([row["id"], at]))])?;
        told += 1;
    }
    Ok(json!({ "told": told }))
}

/// A note's text without the addresses of its mentions.
fn words(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    while let Some(end) = rest.find("](mention:user/") {
        let start = rest[..end].rfind('[');
        let after = rest[end..].find(')').map(|close| end + close + 1);
        let (Some(start), Some(after)) = (start, after) else { break };
        out.push_str(&rest[..start]);
        out.push_str(&rest[start + 1..end].replace('\\', ""));
        rest = &rest[after..];
    }
    out.push_str(rest);
    out.replace('\n', " ")
}

#[cfg(test)]
#[path = "tests_notes.rs"]
mod tests;
