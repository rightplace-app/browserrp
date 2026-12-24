//! The saved tab list of one Browser, in the Resource's own storage on this computer.

use rp_applet_guest::{uuid_v4, MethodError};
use serde_json::{json, Value};

use crate::address::{is_web_address, to_address};
use crate::Host;

/// At most this many website tabs, matching Core's limit of views per page.
pub const MAX_TABS: usize = 32;
const KEY: &str = "tabs";

/// An agent asked the person to do something in a tab (sign in, a human check).
#[derive(Clone, Debug, PartialEq)]
pub struct HandOff {
    pub reason: String,
    pub message: String,
    pub done: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Tab {
    pub id: String,
    /// `None`: an empty new tab.
    pub url: Option<String>,
    pub title: String,
    /// The short name agents use, `t1`. Never given to another tab of this Browser.
    pub handle: String,
    /// Opened by an agent (decision D5).
    pub by_agent: bool,
    pub hand_off: Option<HandOff>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Saved {
    /// Raised by every write, so a page knows whether its copy is behind.
    pub rev: u64,
    pub next_handle: u64,
    pub start: String,
    pub tabs: Vec<Tab>,
    pub active_id: String,
}

impl Saved {
    pub fn new_tab(&mut self, url: Option<String>, title: &str, by_agent: bool) -> Tab {
        Tab { id: uuid_v4(), url, title: title.to_owned(), handle: self.take_handle(), by_agent, hand_off: None }
    }

    pub fn take_handle(&mut self) -> String {
        self.next_handle += 1;
        format!("t{}", self.next_handle)
    }

    /// The list a Browser never saved opens with: its start address, or one empty tab.
    fn first(start: String) -> Self {
        let mut saved = Saved { start: start.clone(), ..Saved::default() };
        let tab = saved.new_tab(Some(start).filter(|url| !url.is_empty()), "", false);
        saved.active_id = tab.id.clone();
        saved.tabs.push(tab);
        saved
    }

    pub fn to_json(&self) -> Value {
        json!({
            "rev": self.rev,
            "nextHandle": self.next_handle,
            "start": self.start,
            "activeId": self.active_id,
            "tabs": self.tabs.iter().map(|tab| json!({
                "id": tab.id, "url": tab.url, "title": tab.title,
                "handle": tab.handle, "by": if tab.by_agent { "agent" } else { "person" },
                "handOff": tab.hand_off.as_ref().map(|hand_off| json!({
                    "reason": hand_off.reason, "message": hand_off.message, "done": hand_off.done,
                })),
            })).collect::<Vec<_>>(),
        })
    }

    /// Reads a stored value; a tab without a handle (the list pages kept before 0.15.0)
    /// is given one.
    pub fn from_json(value: &Value) -> Option<Self> {
        let mut saved = Saved {
            rev: value.get("rev").and_then(Value::as_u64).unwrap_or(0),
            next_handle: value.get("nextHandle").and_then(Value::as_u64).unwrap_or(0),
            start: value.get("start")?.as_str()?.to_owned(),
            active_id: value.get("activeId").and_then(Value::as_str).unwrap_or("").to_owned(),
            tabs: Vec::new(),
        };
        for item in value.get("tabs")?.as_array()? {
            let Some(id) = item.get("id").and_then(Value::as_str).filter(|id| !id.is_empty()) else { continue };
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
            });
        }
        if saved.tabs.is_empty() {
            return None;
        }
        if !saved.tabs.iter().any(|tab| tab.id == saved.active_id) {
            saved.active_id = saved.tabs[0].id.clone();
        }
        Some(saved)
    }
}

/// Runs `action` with nobody else changing this Browser's list. Core also releases the
/// lock when the call ends.
pub fn with_lock<T>(ctx: Host, resource_id: &str, action: impl FnOnce() -> Result<T, MethodError>) -> Result<T, MethodError> {
    let granted = ctx.op("lock.acquire", json!({ "key": format!("tabs:{resource_id}") }))?;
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

/// What is stored for this Browser, if its start address is still the one it was kept
/// under (a changed setting starts the Browser there again).
pub fn read(ctx: Host, resource_id: &str, start: &str) -> Result<Option<Saved>, MethodError> {
    let stored = match ctx.op("storage.get", json!({ "key": KEY }))?.as_str() {
        Some(raw) => parse(raw),
        // Before 0.15.0 the page kept the list in the Applet's state. It stays there.
        None => ctx
            .op("appletState.get", json!({ "scopeKey": format!("tabs:{resource_id}") }))
            .ok()
            .and_then(|value| value.as_str().and_then(parse)),
    };
    Ok(match stored {
        Some(saved) if saved.start == start => Some(saved),
        // The counter and the revision go on: a handle never comes back as another tab.
        Some(old) => {
            let mut saved = Saved { rev: old.rev, next_handle: old.next_handle, ..Saved::default() };
            let fresh = Saved::first(start.to_owned());
            saved.start = fresh.start;
            saved.tabs = fresh.tabs;
            saved.active_id = fresh.active_id;
            saved.tabs[0].handle = saved.take_handle();
            Some(saved)
        }
        None => None,
    })
}

pub fn read_or_first(ctx: Host, resource_id: &str) -> Result<Saved, MethodError> {
    let start = start_address(ctx)?;
    Ok(read(ctx, resource_id, &start)?.unwrap_or_else(|| Saved::first(start)))
}

fn parse(raw: &str) -> Option<Saved> {
    Saved::from_json(&serde_json::from_str(raw).ok()?)
}

pub fn write(ctx: Host, saved: &mut Saved) -> Result<(), MethodError> {
    saved.rev += 1;
    ctx.op("storage.set", json!({ "key": KEY, "value": saved.to_json().to_string() }))?;
    Ok(())
}
