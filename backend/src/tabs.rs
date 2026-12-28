//! The tab tools (`listTabs`, `openTabs`, `closeTabs`) and the page's own load and save.

use std::collections::HashSet;

use rp_applet_guest::MethodError;
use serde_json::{json, Value};

use crate::address::{common_address, has_sign_in, host_of, is_web_address, same_address};
use crate::pages::{is_private, linked, live_ids};
use crate::store::{current, start_address, to_change, with_lock, write, Saved, Tab, MAX_TABS, MOST_TABS};
use crate::{resource_id, text, Host, MethodResult};

const TITLE_CHARS: usize = 60;

fn cut(value: &str, max: usize) -> String {
    if value.chars().count() <= max {
        return value.to_owned();
    }
    let mut out: String = value.chars().take(max - 1).collect();
    out.push('…');
    out
}

pub fn list_tabs(ctx: Host, params: Value) -> MethodResult {
    let saved = current(ctx, resource_id(&params)?)?;
    let full = params.get("full").and_then(Value::as_bool).unwrap_or(false);
    let live = live_ids(ctx);
    let tabs: Vec<Value> = saved
        .tabs
        .iter()
        .map(|tab| {
            let url = tab.url.as_deref().unwrap_or("");
            let mut row = json!({
                "tab": tab.handle,
                "host": host_of(url),
                "title": if full { tab.title.clone() } else { cut(&tab.title, TITLE_CHARS) },
                "selected": tab.id == saved.active_id,
                "by": if tab.by_agent { "agent" } else { "person" },
            });
            if let Some(live) = &live {
                row["live"] = json!(live.contains(&tab.id));
            }
            if let Some(hand_off) = &tab.hand_off {
                row["handOff"] = json!(if hand_off.done { "done" } else { "waiting" });
            }
            if full {
                row["url"] = json!(tab.url);
            }
            row
        })
        .collect();
    Ok(json!({ "count": open_count(&saved), "limit": MAX_TABS, "tabs": tabs }))
}

/// Tabs with an address: an empty one is not something to look through.
fn open_count(saved: &Saved) -> usize {
    saved.tabs.iter().filter(|tab| tab.url.is_some()).count()
}

pub fn open_tabs(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    if is_private(ctx) {
        return Ok(private());
    }
    let from_links;
    let entries = match (params.get("urls").and_then(Value::as_array), params.get("links").filter(|links| links.is_object())) {
        (Some(urls), None) => urls,
        (None, Some(links)) => match linked(ctx, &current(ctx, resource)?, links) {
            Ok(urls) => {
                from_links = urls;
                &from_links
            }
            Err(answer) => return Ok(answer),
        },
        _ => return Err(MethodError::invalid("name either urls or links")),
    };
    if entries.is_empty() || entries.len() > MAX_TABS {
        return Err(MethodError::invalid("name 1 to 32 addresses"));
    }
    let answer = with_lock(ctx, resource, || {
        let mut saved = to_change(ctx, resource)?;
        let answer = add(&mut saved, entries);
        if !answer.added.is_empty() {
            write(ctx, resource, &mut saved)?;
        }
        Ok((answer, open_count(&saved)))
    });
    let (answer, count) = answer?;
    if !answer.added.is_empty() {
        let n = answer.added.len();
        let title = if n == 1 { "Opened 1 tab".to_owned() } else { format!("Opened {n} tabs") };
        log_activity(ctx, &title);
    }
    Ok(json!({
        "added": answer.added, "existing": answer.existing, "skipped": answer.skipped,
        "count": count, "limit": MAX_TABS,
    }))
}

fn private() -> Value {
    json!({ "error": "private_session", "message": "Private browsing is on: agents do not work in it." })
}

#[derive(Default)]
struct Added {
    added: Vec<Value>,
    existing: Vec<Value>,
    skipped: Vec<Value>,
}

/// Adds the addresses after the last tab, in order. The first fills a Browser that has
/// only an empty tab. The person's shown tab stays shown.
fn add(saved: &mut Saved, entries: &[Value]) -> Added {
    let mut answer = Added::default();
    for entry in entries {
        let (url, title) = match entry {
            Value::String(url) => (url.trim(), ""),
            other => (text(other, "url").unwrap_or("").trim(), text(other, "title").unwrap_or("")),
        };
        if !is_web_address(url) {
            answer.skipped.push(json!({ "url": cut(url, 200), "reason": "not_http" }));
            continue;
        }
        if has_sign_in(url) {
            // Never repeated back: it holds a password.
            answer.skipped.push(json!({ "url": host_of(url), "reason": "carries_a_password" }));
            continue;
        }
        if let Some(tab) = saved.tabs.iter().find(|tab| tab.url.as_deref().is_some_and(|open| same_address(open, url))) {
            answer.existing.push(json!({ "tab": tab.handle, "host": host_of(url) }));
            continue;
        }
        let only_empty = saved.tabs.len() == 1 && saved.tabs[0].url.is_none();
        if only_empty {
            let tab = &mut saved.tabs[0];
            tab.url = Some(url.to_owned());
            tab.title = title.to_owned();
            tab.by_agent = true;
            answer.added.push(json!({ "tab": tab.handle, "host": host_of(url) }));
            continue;
        }
        if saved.tabs.len() >= MAX_TABS {
            answer.skipped.push(json!({ "url": cut(url, 200), "reason": "limit" }));
            continue;
        }
        let tab = saved.new_tab(Some(url.to_owned()), title, true);
        answer.added.push(json!({ "tab": tab.handle, "host": host_of(url) }));
        saved.tabs.push(tab);
    }
    answer
}

pub fn close_tabs(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let handles: Vec<&str> = params.get("tabs").and_then(Value::as_array).map(|tabs| tabs.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    if handles.is_empty() {
        return Err(MethodError::invalid("tabs must name at least one tab, such as t4"));
    }
    if is_private(ctx) {
        return Ok(private());
    }
    let person_too = params.get("includePersonTabs").and_then(Value::as_bool).unwrap_or(false);
    let (closed, kept) = with_lock(ctx, resource, || {
        let mut saved = to_change(ctx, resource)?;
        let (closed, kept) = close(&mut saved, &handles, person_too);
        if !closed.is_empty() {
            write(ctx, resource, &mut saved)?;
        }
        Ok((closed, kept))
    })?;
    if !closed.is_empty() {
        let n = closed.len();
        log_activity(ctx, &if n == 1 { "Closed 1 tab".to_owned() } else { format!("Closed {n} tabs") });
    }
    Ok(json!({ "closed": closed, "kept": kept }))
}

fn close(saved: &mut Saved, handles: &[&str], person_too: bool) -> (Vec<String>, Vec<Value>) {
    let mut closed = Vec::new();
    let mut kept = Vec::new();
    for handle in handles {
        let Some(index) = saved.tabs.iter().position(|tab| tab.handle == *handle) else {
            if !closed.iter().any(|done| done == handle) {
                kept.push(json!({ "tab": handle, "reason": "not_found" }));
            }
            continue;
        };
        if !saved.tabs[index].by_agent && !person_too {
            kept.push(json!({ "tab": handle, "reason": "opened_by_person" }));
            continue;
        }
        let tab = saved.tabs.remove(index);
        if saved.tabs.is_empty() {
            let empty = saved.new_tab(None, "", false);
            saved.tabs.push(empty);
        }
        if saved.active_id == tab.id {
            saved.active_id = saved.tabs[index.min(saved.tabs.len() - 1)].id.clone();
        }
        closed.push(tab.handle);
    }
    (closed, kept)
}

/// For the page as it opens, and after a change of somebody else.
pub fn load_tabs(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let start = start_address(ctx)?;
    let saved = current(ctx, resource)?;
    Ok(json!({ "start": start, "saved": saved.to_json() }))
}

/// The page's tabs as they are now. `baseRev` is the revision the page last took; when the
/// list changed since, nothing is written and the current list comes back to be merged.
pub fn save_tabs(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let base = params.get("baseRev").and_then(Value::as_u64).unwrap_or(0);
    let start = text(&params, "start").unwrap_or("");
    let incoming = Saved::from_json(&json!({
        "start": start, "tabs": params.get("tabs"), "activeId": params.get("activeId"),
    }))
    .ok_or_else(|| MethodError::invalid("tabs must hold at least one tab"))?;
    if incoming.tabs.len() > MOST_TABS || !all_different(&incoming.tabs) {
        return Err(MethodError::invalid("tabs must be at most 96, each with an id of its own"));
    }
    with_lock(ctx, resource, || {
        let now = to_change(ctx, resource)?;
        if now.rev != base {
            return Ok(json!({ "conflict": true, "rev": now.rev, "saved": now.to_json() }));
        }
        let mut next = keep_names(now, incoming);
        write(ctx, resource, &mut next)?;
        Ok(json!({ "conflict": false, "rev": next.rev, "common": common(&next) }))
    })
}

/// The tabs everybody has, with the address each has for them.
fn common(saved: &Saved) -> Value {
    saved.tabs.iter().filter_map(|tab| Some((tab.id.clone(), json!(tab.common.as_ref()?)))).collect::<serde_json::Map<_, _>>().into()
}

/// "Keep this page for everyone": the page this person is at becomes the tab's address for all.
pub fn keep_tab(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let id = text(&params, "tabId").ok_or_else(|| MethodError::invalid("tabId is required"))?;
    with_lock(ctx, resource, || {
        let mut saved = to_change(ctx, resource)?;
        let tab = saved.tabs.iter_mut().find(|tab| tab.id == id).ok_or_else(|| MethodError::coded("no_such_tab", "This tab is closed."))?;
        let url = tab.url.as_deref().and_then(common_address).ok_or_else(|| MethodError::coded("not_for_others", "This page cannot be shared."))?;
        if tab.common.as_ref().is_some_and(|common| *common != url) {
            tab.common = Some(url);
            write(ctx, resource, &mut saved)?;
        }
        Ok(json!({ "rev": saved.rev, "common": common(&saved) }))
    })
}

fn all_different(tabs: &[Tab]) -> bool {
    let mut seen = HashSet::new();
    tabs.iter().all(|tab| seen.insert(tab.id.as_str()))
}

/// The page's list with the handles and marks the store already gave those tabs. The page
/// knows neither, so it cannot change them.
fn keep_names(mut now: Saved, incoming: Saved) -> Saved {
    let known = std::mem::take(&mut now.tabs);
    for tab in incoming.tabs {
        let tab = match known.iter().find(|known| known.id == tab.id) {
            Some(known) => Tab { url: tab.url, title: tab.title, ..known.clone() },
            None => Tab { handle: now.take_handle(), by_agent: false, hand_off: None, common: None, position: None, ..tab },
        };
        now.tabs.push(tab);
    }
    now.active_id = incoming.active_id;
    now
}

/// Never an address or typed text: an activity is read outside this Browser.
pub(crate) fn log_activity(ctx: Host, title: &str) {
    let _ = ctx.op("activity.log", json!({ "title": title }));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(tabs: &[(&str, Option<&str>, bool)]) -> Saved {
        let mut saved = Saved::default();
        for (id, url, by_agent) in tabs {
            let handle = saved.take_handle();
            saved.tabs.push(Tab { id: (*id).into(), url: url.map(str::to_owned), title: String::new(), handle, by_agent: *by_agent, ..Tab::default() });
        }
        saved.active_id = saved.tabs[0].id.clone();
        saved
    }

    #[test]
    fn addresses_fill_the_empty_tab_then_follow_it() {
        let mut list = saved(&[("a", None, false)]);
        let answer = add(&mut list, &[json!("https://a.example/"), json!({ "url": "https://b.example/x", "title": "B" }), json!("https://a.example"), json!("ftp://c.example"), json!("https://me:pw@d.example/")]);
        assert_eq!(answer.added, vec![json!({ "tab": "t1", "host": "a.example" }), json!({ "tab": "t2", "host": "b.example" })]);
        assert_eq!(answer.existing, vec![json!({ "tab": "t1", "host": "a.example" })]);
        assert_eq!(answer.skipped[0]["reason"], "not_http");
        assert_eq!(answer.skipped[1], json!({ "url": "d.example", "reason": "carries_a_password" }));
        assert_eq!(list.active_id, "a");
        assert_eq!(list.tabs[1].title, "B");
        assert!(list.tabs.iter().all(|tab| tab.by_agent));
    }

    #[test]
    fn nothing_is_closed_to_make_room() {
        let mut list = saved(&[("a", Some("https://a.example/"), false)]);
        let many: Vec<Value> = (0..32).map(|i| json!(format!("https://s{i}.example/"))).collect();
        let answer = add(&mut list, &many);
        assert_eq!(answer.added.len(), 31);
        assert_eq!(answer.skipped, vec![json!({ "url": "https://s31.example/", "reason": "limit" })]);
        assert_eq!(list.tabs.len(), MAX_TABS);
    }

    #[test]
    fn a_persons_tab_stays_unless_named_as_theirs() {
        let mut list = saved(&[("a", Some("https://a.example/"), false), ("b", Some("https://b.example/"), true)]);
        let (closed, kept) = close(&mut list, &["t1", "t2", "t9"], false);
        assert_eq!(closed, vec!["t2"]);
        assert_eq!(kept, vec![json!({ "tab": "t1", "reason": "opened_by_person" }), json!({ "tab": "t9", "reason": "not_found" })]);
        let (closed, _) = close(&mut list, &["t1"], true);
        assert_eq!(closed, vec!["t1"]);
        assert_eq!((list.tabs.len(), list.tabs[0].url.clone(), list.tabs[0].handle.as_str()), (1, None, "t3"));
        assert_eq!(list.active_id, list.tabs[0].id);
    }

    #[test]
    fn a_save_keeps_handles_and_marks_and_never_reuses_a_handle() {
        let mut current = saved(&[("a", Some("https://a.example/"), false), ("b", Some("https://b.example/"), true)]);
        current.rev = 4;
        let incoming = Saved::from_json(&json!({ "start": "", "activeId": "c", "tabs": [
            { "id": "b", "url": "https://b.example/2", "title": "B2" }, { "id": "c", "url": null, "title": "" },
        ] })).unwrap();
        let next = keep_names(current, incoming);
        assert_eq!(next.tabs.iter().map(|tab| (tab.handle.as_str(), tab.by_agent)).collect::<Vec<_>>(), vec![("t2", true), ("t3", false)]);
        assert_eq!((next.rev, next.active_id.as_str()), (4, "c"));
    }

    #[test]
    fn a_list_from_before_handles_is_read() {
        let list = Saved::from_json(&json!({ "start": "", "activeId": "zzz", "tabs": [
            { "id": "a", "url": "https://a.example/", "title": "A" }, { "id": "", "url": null }, { "id": "x", "url": "ftp://x" },
        ] })).unwrap();
        assert_eq!((list.tabs.len(), list.tabs[0].handle.as_str(), list.active_id.as_str()), (1, "t1", "a"));
        assert!(Saved::from_json(&json!({ "start": "", "tabs": [] })).is_none());
    }
}
