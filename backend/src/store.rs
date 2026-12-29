//! The tabs of one Browser. The list itself is what its people have in common: a row for each
//! tab in the `tabs` table, with the address the tab was opened with. Where this person is in a
//! tab, which one they show and what agents were promised stays in the Resource's own storage on
//! this computer.

use rp_applet_guest::{uuid_v4, MethodError};
use serde_json::{json, Value};

use crate::address::{common_address, host_of, is_web_address, to_address};
use crate::db::{self, NOTES};
use crate::Host;

/// At most this many website tabs are opened, matching Core's limit of views per page.
pub const MAX_TABS: usize = 32;
/// Two people can each open their last one at the same moment: that many are still read and kept.
pub const MOST_TABS: usize = 96;
const KEY: &str = "tabs";
/// Between two neighbours, so that a tab put between them needs no other row changed.
const STEP: i64 = 1 << 20;
const TITLE_CHARS: usize = 200;

/// An agent asked the person to do something in a tab (sign in, a human check).
#[derive(Clone, Debug, PartialEq)]
pub struct HandOff {
    pub reason: String,
    pub message: String,
    pub done: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tab {
    pub id: String,
    /// Where this person is in it. `None`: an empty new tab.
    pub url: Option<String>,
    pub title: String,
    /// The short name agents use, `t1`. Never given to another tab of this Browser on this computer.
    pub handle: String,
    /// Opened by an agent (decision D5).
    pub by_agent: bool,
    pub hand_off: Option<HandOff>,
    /// The address everybody finds in it. `None`: only this person has the tab.
    pub common: Option<String>,
    pub position: Option<i64>,
}

/// A tab as all see it.
#[derive(Clone, Debug, PartialEq)]
struct Row {
    id: String,
    url: String,
    title: String,
    position: i64,
    by_agent: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Saved {
    /// Raised by every write and by every change of somebody else, so a page knows whether its
    /// copy is behind.
    pub rev: u64,
    pub next_handle: u64,
    pub start: String,
    pub tabs: Vec<Tab>,
    pub active_id: String,
    /// The common rows this was made from.
    rows: Vec<Row>,
    /// Their mark when this computer last wrote or took them.
    seen: String,
}

impl Saved {
    pub fn new_tab(&mut self, url: Option<String>, title: &str, by_agent: bool) -> Tab {
        Tab { id: uuid_v4(), url, title: title.to_owned(), handle: self.take_handle(), by_agent, ..Tab::default() }
    }

    pub fn take_handle(&mut self) -> String {
        self.next_handle += 1;
        format!("t{}", self.next_handle)
    }

    /// Shows the start address. Its tab has the same id for everybody, so that it is one tab when
    /// two people open the Browser for the first time.
    fn open_start(&mut self, resource_id: &str, start: &str) {
        self.start = start.to_owned();
        if start.is_empty() {
            return;
        }
        let id = start_id(resource_id, start);
        if !self.tabs.iter().any(|tab| tab.id == id) {
            self.tabs.retain(|tab| tab.url.is_some());
            let mut tab = self.new_tab(Some(start.to_owned()), "", false);
            tab.id = id.clone();
            self.tabs.push(tab);
        }
        self.active_id = id;
    }

    /// At least one tab, and one that is shown.
    fn complete(&mut self) {
        if self.tabs.is_empty() {
            let tab = self.new_tab(None, "", false);
            self.tabs.push(tab);
        }
        if !self.tabs.iter().any(|tab| tab.id == self.active_id) {
            self.active_id = self.tabs[0].id.clone();
        }
    }

    /// For the page.
    pub fn to_json(&self) -> Value {
        json!({
            "rev": self.rev,
            "nextHandle": self.next_handle,
            "start": self.start,
            "activeId": self.active_id,
            "tabs": self.tabs.iter().map(|tab| json!({
                "id": tab.id, "url": tab.url, "title": tab.title,
                "handle": tab.handle, "by": if tab.by_agent { "agent" } else { "person" },
                "common": tab.common,
                "handOff": tab.hand_off.as_ref().map(|hand_off| json!({
                    "reason": hand_off.reason, "message": hand_off.message, "done": hand_off.done,
                })),
            })).collect::<Vec<_>>(),
        })
    }

    /// For this computer's own storage.
    fn stored(&self) -> Value {
        let mut value = self.to_json();
        value["seen"] = json!(self.seen);
        for (row, tab) in value["tabs"].as_array_mut().into_iter().flatten().zip(&self.tabs) {
            row["position"] = json!(tab.position);
        }
        value
    }

    /// Reads a stored value; a tab without a handle (the list pages kept before 0.15.0)
    /// is given one.
    pub fn from_json(value: &Value) -> Option<Self> {
        let mut saved = Saved {
            rev: value.get("rev").and_then(Value::as_u64).unwrap_or(0),
            next_handle: value.get("nextHandle").and_then(Value::as_u64).unwrap_or(0),
            start: value.get("start")?.as_str()?.to_owned(),
            active_id: value.get("activeId").and_then(Value::as_str).unwrap_or("").to_owned(),
            seen: value.get("seen").and_then(Value::as_str).unwrap_or("").to_owned(),
            ..Saved::default()
        };
        for item in value.get("tabs")?.as_array()? {
            let Some(id) = item.get("id").and_then(Value::as_str).filter(|id| is_id(id)) else { continue };
            let url = match item.get("url") {
                Some(Value::String(url)) if is_web_address(url) => Some(url.clone()),
                Some(Value::Null) | None => None,
                Some(_) => continue,
            };
            let handle = match item.get("handle").and_then(Value::as_str).filter(|handle| !handle.is_empty()) {
                Some(handle) => handle.to_owned(),
                None => saved.take_handle(),
            };
            saved.tabs.push(Tab {
                id: id.to_owned(),
                url,
                title: item.get("title").and_then(Value::as_str).unwrap_or("").to_owned(),
                handle,
                by_agent: item.get("by").and_then(Value::as_str) == Some("agent"),
                hand_off: item.get("handOff").and_then(|value| {
                    Some(HandOff {
                        reason: value.get("reason")?.as_str()?.to_owned(),
                        message: value.get("message")?.as_str()?.to_owned(),
                        done: value.get("done")?.as_bool()?,
                    })
                }),
                common: item.get("common").and_then(Value::as_str).map(str::to_owned),
                position: item.get("position").and_then(Value::as_i64),
            });
        }
        if saved.tabs.is_empty() {
            return None;
        }
        saved.complete();
        Some(saved)
    }

    /// This computer's own list with what everybody has now: a tab somebody closed goes, a new one
    /// comes, and one whose common address was changed is there again.
    fn with_rows(mut self, rows: Vec<Row>) -> Self {
        let mine = std::mem::take(&mut self.tabs);
        for row in &rows {
            let own = mine.iter().find(|tab| tab.id == row.id);
            let stays = own.filter(|own| own.common.as_deref() == Some(row.url.as_str()) || own.common.is_none());
            self.tabs.push(Tab {
                id: row.id.clone(),
                url: stays.and_then(|own| own.url.clone()).or_else(|| Some(row.url.clone())),
                title: stays.map(|own| own.title.clone()).filter(|title| !title.is_empty()).unwrap_or_else(|| row.title.clone()),
                handle: own.map(|own| own.handle.clone()).unwrap_or_default(),
                by_agent: row.by_agent,
                hand_off: own.and_then(|own| own.hand_off.clone()),
                common: Some(row.url.clone()),
                position: Some(row.position),
            });
        }
        self.tabs.extend(mine.into_iter().filter(|tab| tab.common.is_none() && !rows.iter().any(|row| row.id == tab.id)));
        self.tabs.sort_by_key(|tab| tab.position.unwrap_or(i64::MAX));
        for at in 0..self.tabs.len() {
            if self.tabs[at].handle.is_empty() {
                self.tabs[at].handle = self.take_handle();
            }
        }
        self.rows = rows;
        self
    }
}

fn is_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// FNV-1a: only to tell values apart, never to prove one.
fn mark(parts: &[&str]) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for part in parts {
        for byte in part.bytes().chain([0]) {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
        }
    }
    format!("{hash:016x}")
}

fn start_id(resource_id: &str, start: &str) -> String {
    format!("start-{}", mark(&[resource_id, start]))
}

fn mark_rows(rows: &[Row]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = rows.iter().map(|row| format!("{}|{}|{}|{}", row.id, row.position, row.url, row.title)).collect();
    mark(&lines.iter().map(String::as_str).collect::<Vec<_>>())
}

/// The rows everybody has. Somebody else may have written them: what is no tab is left out.
fn common_rows(ctx: Host) -> Result<Vec<Row>, MethodError> {
    db::open(ctx)?;
    let found = db::query(ctx, NOTES, "SELECT id, url, title, position, by_agent FROM tabs ORDER BY position, id LIMIT ?1", json!([MOST_TABS]))?;
    Ok(found
        .iter()
        .filter_map(|row| {
            let id = row["id"].as_str().filter(|id| is_id(id))?;
            let url = row["url"].as_str().filter(|url| common_address(url).as_deref() == Some(*url))?;
            Some(Row {
                id: id.to_owned(),
                url: url.to_owned(),
                title: row["title"].as_str().unwrap_or("").chars().take(TITLE_CHARS).collect(),
                position: row["position"].as_i64()?,
                by_agent: row["by_agent"].as_i64() == Some(1),
            })
        })
        .collect())
}

/// Runs `action` with nobody else changing this Browser's list. Core also releases the
/// lock when the call ends.
pub fn with_lock<T>(ctx: Host, resource_id: &str, action: impl FnOnce() -> Result<T, MethodError>) -> Result<T, MethodError> {
    locked(ctx, &format!("tabs:{resource_id}"), action)
}

pub fn locked<T>(ctx: Host, key: &str, action: impl FnOnce() -> Result<T, MethodError>) -> Result<T, MethodError> {
    let granted = ctx.op("lock.acquire", json!({ "key": key }))?;
    let outcome = action();
    let _ = ctx.op("lock.release", json!({ "lockRef": granted.get("lockRef").cloned().unwrap_or(Value::Null) }));
    outcome
}

/// The Browser's start address (its optional `url` setting), or empty.
pub fn start_address(ctx: Host) -> Result<String, MethodError> {
    let answer = ctx.op("resource.getConfig", json!({}))?;
    let parsed;
    let config = match &answer {
        Value::String(raw) => {
            parsed = serde_json::from_str::<Value>(raw).unwrap_or(Value::Null);
            &parsed
        }
        other => other,
    };
    Ok(config.get("url").and_then(Value::as_str).and_then(to_address).unwrap_or_default())
}

/// The list as it is now. Inside `with_lock`: what is new in it is noted on this computer.
/// `start` is the Browser's start address; a changed one is shown in a tab of its own.
pub fn read(ctx: Host, resource_id: &str, start: &str) -> Result<Saved, MethodError> {
    let stored = match ctx.op("storage.get", json!({ "key": KEY }))?.as_str() {
        Some(raw) => parse(raw),
        // Before 0.15.0 the page kept the list in the Applet's state. It stays there.
        None => ctx
            .op("appletState.get", json!({ "scopeKey": format!("tabs:{resource_id}") }))
            .ok()
            .and_then(|value| value.as_str().and_then(parse)),
    };
    let rows = common_rows(ctx)?;
    let first = stored.is_none();
    let before = stored.unwrap_or_default();
    let before_empty = before.seen.is_empty();
    let known = (before.next_handle, before.start.clone(), before.seen.clone());
    let mut saved = before.with_rows(rows);
    if first && !saved.rows.is_empty() {
        saved.start = start.to_owned();
    } else if first || saved.start != start {
        saved.open_start(resource_id, start);
    } else if before_empty && !saved.rows.is_empty() {
        // Others had tabs all along; they only arrived now. The start address stood in for them.
        let id = start_id(resource_id, start);
        saved.tabs.retain(|tab| tab.id != id || tab.common.is_some() || tab.url.as_deref().map(host_of) != Some(host_of(start)));
    }
    saved.complete();
    saved.seen = mark_rows(&saved.rows);
    if first || known != (saved.next_handle, saved.start.clone(), saved.seen.clone()) {
        saved.rev += 1;
        keep(ctx, &saved)?;
    }
    Ok(saved)
}

/// The list for a call that changes nothing.
pub fn current(ctx: Host, resource_id: &str) -> Result<Saved, MethodError> {
    let start = start_address(ctx)?;
    with_lock(ctx, resource_id, || read(ctx, resource_id, &start))
}

/// The list to change, inside `with_lock`.
pub fn to_change(ctx: Host, resource_id: &str) -> Result<Saved, MethodError> {
    let start = start_address(ctx)?;
    read(ctx, resource_id, &start)
}

fn parse(raw: &str) -> Option<Saved> {
    Saved::from_json(&serde_json::from_str(raw).ok()?)
}

fn keep(ctx: Host, saved: &Saved) -> Result<(), MethodError> {
    ctx.op("storage.set", json!({ "key": KEY, "value": saved.stored().to_string() }))?;
    Ok(())
}

/// Whether RightPlace refused a change because this person may only look.
fn may_only_look(error: &MethodError) -> bool {
    const READ_ONLY: &str = "resource_read_only";
    error.code.as_deref() == Some(READ_ONLY) || error.message.contains(READ_ONLY)
}

/// Keeps `saved`, which was made from `read` in the same lock: what is common of it for everybody,
/// one row at a time, and the rest here. Somebody who may only look keeps their new tabs to themselves.
pub fn write(ctx: Host, resource_id: &str, saved: &mut Saved) -> Result<(), MethodError> {
    place(&mut saved.tabs);
    let start = start_id(resource_id, &saved.start);
    // The start address alone is what everybody opens with anyway.
    let alone = saved.rows.is_empty() && saved.tabs.iter().all(|tab| tab.id == start || tab.url.as_deref().and_then(common_address).is_none());
    let mut rows: Vec<Row> = Vec::new();
    let mut statements: Vec<(&str, Value)> = Vec::new();
    // What a person who may only look must be told of.
    let mut must = false;
    for tab in &saved.tabs {
        let position = tab.position.unwrap_or(0);
        let here = tab.url.as_deref().and_then(common_address);
        let title: String = tab.title.chars().take(TITLE_CHARS).collect();
        if let Some(row) = saved.rows.iter().find(|row| row.id == tab.id) {
            let mut next = row.clone();
            if let Some(url) = tab.common.clone().filter(|url| *url != row.url) {
                next.url = url;
                must = true;
                next.title = title.clone();
            }
            if next.title.is_empty() && here.as_deref() == Some(next.url.as_str()) {
                next.title = title;
            }
            next.position = position;
            if (&next.url, &next.title) != (&row.url, &row.title) {
                statements.push(("UPDATE tabs SET url = ?2, title = ?3 WHERE id = ?1", json!([next.id, next.url, next.title])));
            }
            if next.position != row.position {
                statements.push(("UPDATE tabs SET position = ?2 WHERE id = ?1", json!([next.id, next.position])));
            }
            rows.push(next);
        } else if let Some(url) = here.filter(|_| !alone) {
            statements.push((
                "INSERT INTO tabs (id, url, title, position, by_agent, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO NOTHING",
                json!([tab.id, url, title, position, i64::from(tab.by_agent), db::now()]),
            ));
            rows.push(Row { id: tab.id.clone(), url, title, position, by_agent: tab.by_agent });
        }
    }
    let closed: Vec<&Row> = saved.rows.iter().filter(|row| !saved.tabs.iter().any(|tab| tab.id == row.id)).collect();
    must |= !closed.is_empty();
    for row in closed {
        statements.push(("DELETE FROM tabs WHERE id = ?1", json!([row.id])));
    }
    if !statements.is_empty() {
        match db::batch(ctx, NOTES, &statements) {
            Ok(()) => {
                for tab in &mut saved.tabs {
                    tab.common = rows.iter().find(|row| row.id == tab.id).map(|row| row.url.clone());
                }
                rows.sort_by(|a, b| (a.position, &a.id).cmp(&(b.position, &b.id)));
                saved.rows = rows;
                saved.seen = mark_rows(&saved.rows);
                let _ = ctx.op("eventEmit", json!({ "name": "@rightplace/browser.updated", "payload": { "resourceId": resource_id } }));
            }
            Err(error) if may_only_look(&error) && !must => {}
            Err(error) => return Err(error),
        }
    }
    saved.rev += 1;
    keep(ctx, saved)
}

/// Gives every tab a position that keeps the order of `tabs`, and moves as few as it can.
fn place(tabs: &mut [Tab]) {
    let stay = longest_rising(&tabs.iter().map(|tab| tab.position).collect::<Vec<_>>());
    let mut at = 0;
    while at < tabs.len() {
        if stay[at] {
            at += 1;
            continue;
        }
        let end = (at..tabs.len()).find(|&i| stay[i]).unwrap_or(tabs.len());
        let many = (end - at) as i64;
        let low = at.checked_sub(1).and_then(|i| tabs[i].position);
        let high = tabs.get(end).and_then(|tab| tab.position);
        let (from, step) = match (low, high) {
            (Some(low), Some(high)) => (low, (high - low) / (many + 1)),
            (Some(low), None) => (low, STEP),
            (None, Some(high)) => (high - STEP * (many + 1), STEP),
            (None, None) => (0, STEP),
        };
        if step < 1 || from.abs() > i64::MAX / 4 {
            for (i, tab) in tabs.iter_mut().enumerate() {
                tab.position = Some(STEP * (i as i64 + 1));
            }
            return;
        }
        for i in at..end {
            tabs[i].position = Some(from + step * ((i - at) as i64 + 1));
        }
        at = end;
    }
}

/// Which of `positions` can stay: the most of them that already rise.
fn longest_rising(positions: &[Option<i64>]) -> Vec<bool> {
    let mut length = vec![0_usize; positions.len()];
    let mut before = vec![None; positions.len()];
    for i in 0..positions.len() {
        let Some(here) = positions[i] else { continue };
        length[i] = 1;
        for j in 0..i {
            if positions[j].is_some_and(|there| there < here) && length[j] + 1 > length[i] {
                length[i] = length[j] + 1;
                before[i] = Some(j);
            }
        }
    }
    let mut stay = vec![false; positions.len()];
    let mut at = (0..positions.len()).filter(|&i| length[i] > 0).max_by_key(|&i| (length[i], usize::MAX - i));
    while let Some(i) = at {
        stay[i] = true;
        at = before[i];
    }
    stay
}

#[cfg(test)]
#[path = "tests_store.rs"]
mod tests;
