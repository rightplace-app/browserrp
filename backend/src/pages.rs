//! The tools that read and operate the pages in a Browser's tabs, over Core's general
//! `browserView.*` operations. A tab is named by its handle outside and by its saved id
//! to Core: the page opens each view under that id.

use rp_applet_guest::MethodError;
use serde_json::{json, Map, Value};

use crate::address::{host_of, is_web_address, same_address};
use crate::store::{read_or_first, with_lock, write, HandOff, Saved, Tab};
use crate::tabs::log_activity;
use crate::{resource_id, text, Host, MethodResult};

const MAX_FAN_OUT: usize = 16;
/// What a read may ask for, passed on as it is.
const READ_OPTIONS: [&str; 8] = ["mode", "find", "limit", "scope", "since", "fields", "list", "maxChars"];

/// Core's answer to a page operation. An older RightPlace has none of them.
fn page_op(ctx: Host, name: &str, params: Value) -> Result<Value, MethodError> {
    ctx.op(name, params).map_err(|error| {
        let error = MethodError::from(error);
        if error.message.contains("not available to portable methods") {
            MethodError::coded("update_rightplace", "This version of RightPlace cannot let agents work in pages. Update RightPlace.")
        } else {
            error
        }
    })
}

fn refused(code: &str, message: &str) -> Value {
    json!({ "error": code, "message": message })
}

/// The tab of a handle, or the shown one when none is named.
fn find<'a>(saved: &'a Saved, handle: Option<&str>) -> Result<&'a Tab, Value> {
    match handle {
        Some(handle) => saved.tabs.iter().find(|tab| tab.handle == handle).ok_or_else(|| refused("no_such_tab", &format!("This Browser has no tab {handle}. listTabs shows its tabs."))),
        None => saved.tabs.iter().find(|tab| tab.id == saved.active_id).ok_or_else(|| refused("no_such_tab", "This Browser has no tab")),
    }
}

fn options(params: &Value) -> Map<String, Value> {
    READ_OPTIONS.iter().filter_map(|name| params.get(*name).filter(|value| !value.is_null()).map(|value| ((*name).to_owned(), value.clone()))).collect()
}

/// A row of Core's with the tab's handle in place of its id.
fn named(saved: &Saved, mut row: Value) -> Value {
    let handle = row.get("key").and_then(Value::as_str).and_then(|key| saved.tabs.iter().find(|tab| tab.id == key)).map(|tab| tab.handle.clone());
    if let Some(object) = row.as_object_mut() {
        object.remove("key");
        object.insert("tab".into(), json!(handle));
    }
    row
}

pub fn read_tab(ctx: Host, params: Value) -> MethodResult {
    let saved = read_or_first(ctx, resource_id(&params)?)?;
    let tab = match find(&saved, text(&params, "tab")) {
        Ok(tab) if tab.url.is_none() => return Ok(refused("empty_tab", "This tab is empty. Open an address in it with actOnTab goto.")),
        Ok(tab) => tab,
        Err(answer) => return Ok(answer),
    };
    let mut request = options(&params);
    request.insert("keys".into(), json!([tab.id]));
    request.insert("label".into(), json!(text(&params, "label")));
    let answer = page_op(ctx, "browserView.read", Value::Object(request))?;
    Ok(match answer.get("results").and_then(|rows| rows.get(0)) {
        Some(row) => named(&saved, row.clone()),
        None => answer,
    })
}

/// The tabs named, with those that cannot be read answered at once.
fn fan_out<'a>(saved: &'a Saved, params: &'a Value) -> Result<(Vec<&'a Tab>, Vec<Value>), MethodError> {
    let handles: Vec<&str> = params.get("tabs").and_then(Value::as_array).map(|tabs| tabs.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    if handles.is_empty() || handles.len() > MAX_FAN_OUT {
        return Err(MethodError::invalid("tabs must name 1 to 16 tabs, such as t4"));
    }
    let mut tabs = Vec::new();
    let mut rows = Vec::new();
    for handle in handles {
        match find(saved, Some(handle)) {
            Ok(tab) if tab.url.is_some() => tabs.push(tab),
            Ok(_) => rows.push(json!({ "tab": handle, "error": "empty_tab" })),
            Err(_) => rows.push(json!({ "tab": handle, "error": "no_such_tab" })),
        }
    }
    Ok((tabs, rows))
}

fn over_tabs(ctx: Host, params: &Value, operation: &str, list: &str, mut request: Map<String, Value>) -> MethodResult {
    let saved = read_or_first(ctx, resource_id(params)?)?;
    let (tabs, mut rows) = fan_out(&saved, params)?;
    if !tabs.is_empty() {
        request.insert("keys".into(), json!(tabs.iter().map(|tab| &tab.id).collect::<Vec<_>>()));
        request.insert("label".into(), json!(text(params, "label")));
        let answer = page_op(ctx, operation, Value::Object(request))?;
        match answer.get(list).and_then(Value::as_array) {
            Some(found) => rows.splice(0..0, found.iter().map(|row| named(&saved, row.clone()))).for_each(drop),
            None => return Ok(answer),
        }
    }
    Ok(json!({ list: rows }))
}

pub fn read_tabs(ctx: Host, params: Value) -> MethodResult {
    let request = options(&params);
    over_tabs(ctx, &params, "browserView.read", "results", request)
}

pub fn capture_tab(ctx: Host, params: Value) -> MethodResult {
    over_tabs(ctx, &params, "browserView.capture", "files", Map::new())
}

/// The first step of a call on an empty tab may be the address it opens at.
fn first_address(steps: &[Value]) -> Option<String> {
    steps.first()?.get("goto")?.as_str().filter(|address| is_web_address(address)).map(str::to_owned)
}

pub fn act_on_tab(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let mut steps = params.get("steps").and_then(Value::as_array).cloned().filter(|steps| !steps.is_empty()).ok_or_else(|| MethodError::invalid("steps must hold 1 to 20 steps"))?;
    let total = steps.len();
    let mut saved = read_or_first(ctx, resource)?;
    let (id, empty) = match find(&saved, text(&params, "tab")) {
        Ok(tab) => (tab.id.clone(), tab.url.is_none()),
        Err(answer) => return Ok(answer),
    };
    let mut opened_here = 0;
    if empty {
        // An empty tab has no page yet: it opens at the address, as if typed there.
        let Some(address) = first_address(&steps) else {
            return Ok(refused("empty_tab", "This tab is empty: the first step must be goto with an address."));
        };
        saved = with_lock(ctx, resource, || {
            let mut saved = read_or_first(ctx, resource)?;
            if let Some(tab) = saved.tabs.iter_mut().find(|tab| tab.id == id && tab.url.is_none()) {
                tab.url = Some(address);
                tab.by_agent = true;
                write(ctx, &mut saved)?;
            }
            Ok(saved)
        })?;
        steps.remove(0);
        opened_here = 1;
    }
    let handle = saved.tabs.iter().find(|tab| tab.id == id).map(|tab| tab.handle.clone());
    if steps.is_empty() {
        steps.push(json!({ "wait": "settled" }));
    }
    let before: Vec<String> = saved.tabs.iter().map(|tab| tab.id.clone()).collect();
    let mut request = json!({ "key": id, "steps": steps, "label": text(&params, "label") });
    if let Some(then) = params.get("then").filter(|then| then.is_object()) {
        request["then"] = json!(options(then));
    }
    let mut answer = page_op(ctx, "browserView.act", request)?;
    let done = answer.get("done").and_then(Value::as_u64).map_or(0, |done| (done + opened_here).min(total as u64));
    if let Some(row) = answer.as_object_mut() {
        row.insert("tab".into(), json!(handle));
        row.insert("done".into(), json!(done));
        // A site that opened a window of its own got a tab for it, which the page saved.
        let now = read_or_first(ctx, resource)?;
        let opened: Vec<&str> = now.tabs.iter().filter(|tab| !before.contains(&tab.id)).map(|tab| tab.handle.as_str()).collect();
        if !opened.is_empty() {
            row.insert("opened".into(), json!(opened));
        }
    }
    if done > 0 {
        let site = answer.pointer("/view/url").and_then(Value::as_str).map(host_of).unwrap_or_default();
        let count = if done == 1 { "1 step".to_owned() } else { format!("{done} steps") };
        log_activity(ctx, &if site.is_empty() { format!("An agent took {count}") } else { format!("An agent took {count} on {site}") });
    }
    Ok(answer)
}

/// The addresses behind links an agent read, for `openTabs { links }`.
pub fn linked(ctx: Host, saved: &Saved, links: &Value) -> Result<Vec<Value>, Value> {
    let tab = find(saved, text(links, "tab"))?;
    let failed = |error: MethodError| refused(error.code.as_deref().unwrap_or("failed"), &error.message);
    let answer = page_op(ctx, "browserView.links", json!({ "key": tab.id, "refs": links.get("refs") })).map_err(failed)?;
    if answer.get("error").is_some() {
        return Err(answer);
    }
    let mut urls: Vec<Value> = Vec::new();
    for link in answer.get("links").and_then(Value::as_array).into_iter().flatten() {
        if let Some(url) = text(link, "url") {
            if !urls.iter().any(|known| same_address(known["url"].as_str().unwrap_or(""), url)) {
                urls.push(json!({ "url": url, "title": text(link, "title").unwrap_or("") }));
            }
        }
    }
    Ok(urls)
}

/// Whether the Browser keeps nothing now. An older RightPlace does not say.
pub fn is_private(ctx: Host) -> bool {
    ctx.op("browserView.list", json!({})).ok().and_then(|answer| answer.get("private").and_then(Value::as_bool)).unwrap_or(false)
}

/// The saved ids of the tabs that have a page open now, when RightPlace says.
pub fn live_ids(ctx: Host) -> Option<Vec<String>> {
    let answer = ctx.op("browserView.list", json!({})).ok()?;
    Some(answer.get("views")?.as_array()?.iter().filter_map(|view| text(view, "key").map(str::to_owned)).collect())
}

pub fn hand_off_tab(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let message = text(&params, "message").map(str::trim).filter(|message| !message.is_empty()).ok_or_else(|| MethodError::invalid("message must say what the person should do"))?;
    let reason = text(&params, "reason").unwrap_or("other").to_owned();
    with_lock(ctx, resource, || {
        let mut saved = read_or_first(ctx, resource)?;
        let id = match find(&saved, text(&params, "tab")) {
            Ok(tab) => tab.id.clone(),
            Err(answer) => return Ok(answer),
        };
        for tab in saved.tabs.iter_mut().filter(|tab| tab.id == id) {
            tab.hand_off = Some(HandOff { reason: reason.clone(), message: message.chars().take(300).collect(), done: false });
        }
        saved.active_id = id;
        write(ctx, &mut saved)?;
        Ok(json!({ "shown": true }))
    })
}

/// The page's Done button.
pub fn finish_hand_off(ctx: Host, params: Value) -> MethodResult {
    let resource = resource_id(&params)?;
    let id = text(&params, "tabId").ok_or_else(|| MethodError::invalid("tabId is required"))?;
    with_lock(ctx, resource, || {
        let mut saved = read_or_first(ctx, resource)?;
        if let Some(hand_off) = saved.tabs.iter_mut().find(|tab| tab.id == id).and_then(|tab| tab.hand_off.as_mut()) {
            hand_off.done = true;
            write(ctx, &mut saved)?;
        }
        Ok(json!({ "ok": true }))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved() -> Saved {
        Saved::from_json(&json!({ "start": "", "activeId": "b", "tabs": [
            { "id": "a", "url": "https://a.example/", "title": "" }, { "id": "b", "url": null, "title": "" },
        ] })).unwrap()
    }

    #[test]
    fn a_tab_is_found_by_handle_or_is_the_shown_one() {
        let saved = saved();
        assert_eq!(find(&saved, Some("t1")).unwrap().id, "a");
        assert_eq!(find(&saved, None).unwrap().id, "b");
        assert_eq!(find(&saved, Some("t9")).unwrap_err()["error"], "no_such_tab");
    }

    #[test]
    fn a_fan_out_answers_every_tab_it_was_given() {
        let saved = saved();
        let params = json!({ "tabs": ["t1", "t2", "t9"] });
        let (tabs, rows) = fan_out(&saved, &params).unwrap();
        assert_eq!(tabs.iter().map(|tab| tab.id.as_str()).collect::<Vec<_>>(), vec!["a"]);
        assert_eq!(rows, vec![json!({ "tab": "t2", "error": "empty_tab" }), json!({ "tab": "t9", "error": "no_such_tab" })]);
        assert!(fan_out(&saved, &json!({ "tabs": [] })).is_err());
    }

    #[test]
    fn a_row_is_named_by_the_tabs_handle() {
        assert_eq!(named(&saved(), json!({ "key": "a", "lines": [] })), json!({ "tab": "t1", "lines": [] }));
    }

    #[test]
    fn an_empty_tab_opens_only_at_an_address() {
        assert_eq!(first_address(&[json!({ "goto": "https://a.example/" })]).as_deref(), Some("https://a.example/"));
        assert_eq!(first_address(&[json!({ "goto": "back" })]), None);
        assert_eq!(first_address(&[json!({ "click": "a1" })]), None);
    }
}
