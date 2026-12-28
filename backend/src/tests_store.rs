//! One Browser on several computers, each with the person's own place in the tabs.
use super::*;
use crate::tabs::{keep_tab, load_tabs, save_tabs};
use crate::tests_host::{at, host};
use rp_applet_guest::Ctx;

const START: &str = "https://start.example/";

fn load(ctx: &Ctx) -> Value {
    load_tabs(ctx, json!({ "resourceId": "b" })).unwrap()["saved"].clone()
}

/// What the page of this computer does: it takes the list, changes it and saves it.
fn change(ctx: &Ctx, with: impl FnOnce(&mut Vec<Value>)) -> Value {
    let saved = load(ctx);
    let mut tabs = saved["tabs"].as_array().unwrap().clone();
    with(&mut tabs);
    save(ctx, &saved, &tabs).unwrap()
}

fn save(ctx: &Ctx, saved: &Value, tabs: &[Value]) -> Result<Value, MethodError> {
    let active = tabs.last().map(|tab| tab["id"].clone());
    save_tabs(ctx, json!({ "resourceId": "b", "baseRev": saved["rev"], "start": START, "tabs": tabs, "activeId": active }))
}

fn tab(id: &str, url: &str) -> Value {
    json!({ "id": id, "url": url, "title": "" })
}

fn urls(saved: &Value) -> Vec<String> {
    saved["tabs"].as_array().unwrap().iter().map(|tab| tab["url"].as_str().unwrap_or("-").to_owned()).collect()
}

fn ids(saved: &Value) -> Vec<String> {
    saved["tabs"].as_array().unwrap().iter().map(|tab| tab["id"].as_str().unwrap().to_owned()).collect()
}

#[test]
fn the_list_is_common_and_the_place_in_a_tab_is_not() {
    let (ctx, _) = host();
    assert_eq!(urls(&load(&ctx)), vec![START]);
    change(&ctx, |tabs| tabs.push(tab("a", "https://a.example/one?utm_source=x")));
    // Ann reads on; her tab moves, the common one does not.
    change(&ctx, |tabs| tabs[1]["url"] = json!("https://a.example/two"));
    at(1, false);
    let ben = load(&ctx);
    assert_eq!(urls(&ben), vec![START, "https://a.example/one"]);
    change(&ctx, |tabs| {
        tabs[1]["url"] = json!("https://a.example/three");
        tabs.push(tab("b", "https://b.example/"));
    });
    at(0, false);
    let ann = load(&ctx);
    assert_eq!(urls(&ann), vec![START, "https://a.example/two", "https://b.example/"]);
    assert_eq!(ann["activeId"], "a");
    // Ann keeps her page for everybody: Ben is at it now.
    keep_tab(&ctx, json!({ "resourceId": "b", "tabId": "a" })).unwrap();
    at(1, false);
    assert_eq!(urls(&load(&ctx))[1], "https://a.example/two");
}

#[test]
fn a_page_that_is_behind_closes_nothing_of_the_others() {
    let (ctx, _) = host();
    change(&ctx, |tabs| tabs.push(tab("a", "https://a.example/")));
    let old = load(&ctx);
    at(1, false);
    change(&ctx, |tabs| tabs.push(tab("b", "https://b.example/")));
    at(0, false);
    let mut mine = old["tabs"].as_array().unwrap().clone();
    mine.push(tab("c", "https://c.example/"));
    let answer = save(&ctx, &old, &mine).unwrap();
    assert_eq!(answer["conflict"], true);
    assert_eq!(ids(&answer["saved"])[1..], ["a", "b"]);
    // What was closed is closed for everybody.
    change(&ctx, |tabs| tabs.retain(|tab| tab["id"] != "a"));
    at(1, false);
    assert_eq!(ids(&load(&ctx))[1..], ["b"]);
}

#[test]
fn some_tabs_stay_with_their_person() {
    let (ctx, _) = host();
    change(&ctx, |tabs| {
        tabs.push(tab("a", "https://a.example/"));
        tabs.push(json!({ "id": "empty", "url": null, "title": "" }));
        tabs.push(tab("local", "http://localhost:3000/"));
        tabs.push(tab("secret", "https://me:pw@c.example/"));
    });
    assert_eq!(ids(&load(&ctx))[1..], ["a", "empty", "local", "secret"]);
    at(1, false);
    assert_eq!(ids(&load(&ctx))[1..], ["a"]);
}

#[test]
fn somebody_who_may_only_look_opens_tabs_of_their_own() {
    let (ctx, _) = host();
    change(&ctx, |tabs| tabs.push(tab("a", "https://a.example/")));
    at(1, true);
    change(&ctx, |tabs| tabs.push(tab("mine", "https://m.example/")));
    assert_eq!(ids(&load(&ctx))[1..], ["a", "mine"]);
    assert_eq!(load(&ctx)["tabs"][2]["common"], Value::Null);
    let saved = load(&ctx);
    let tabs = saved["tabs"].as_array().unwrap();
    assert!(save(&ctx, &saved, &[tabs[0].clone(), tabs[2].clone()]).is_err());
    at(0, false);
    assert_eq!(ids(&load(&ctx))[1..], ["a"]);
}

#[test]
fn nothing_is_common_before_somebody_opens_a_tab() {
    let (ctx, _) = host();
    // The page saves what it opened with.
    change(&ctx, |_| {});
    let first = ids(&load(&ctx));
    at(1, false);
    assert_eq!(ids(&load(&ctx)), first);
    at(0, false);
    change(&ctx, |tabs| *tabs = vec![tab("a", "https://a.example/")]);
    // The start address only stood in for the list on the other computer.
    at(1, false);
    assert_eq!(ids(&load(&ctx)), ["a"]);
}

#[test]
fn a_tab_somebody_puts_elsewhere_is_there_for_all_and_the_handles_stay() {
    let (ctx, _) = host();
    change(&ctx, |tabs| *tabs = ["a", "b", "c", "d"].iter().map(|id| tab(id, &format!("https://{id}.example/"))).collect());
    let handles = |saved: &Value| saved["tabs"].as_array().unwrap().iter().map(|tab| format!("{}{}", tab["id"].as_str().unwrap(), tab["handle"].as_str().unwrap())).collect::<Vec<_>>();
    at(1, false);
    assert_eq!(handles(&load(&ctx)), ["at1", "bt2", "ct3", "dt4"]);
    change(&ctx, |tabs| tabs.swap(0, 3));
    assert_eq!(handles(&load(&ctx)), ["dt4", "bt2", "ct3", "at1"]);
    at(0, false);
    assert_eq!(ids(&load(&ctx)), ["d", "b", "c", "a"]);
}

#[test]
fn only_what_moved_gets_another_position() {
    let make = |positions: &[Option<i64>]| positions.iter().map(|&position| Tab { position, ..Tab::default() }).collect::<Vec<_>>();
    let placed = |positions: &[Option<i64>]| {
        let mut tabs = make(positions);
        place(&mut tabs);
        tabs.iter().map(|tab| tab.position.unwrap()).collect::<Vec<_>>()
    };
    assert_eq!(placed(&[Some(40), Some(10), Some(20), Some(30)])[1..], [10, 20, 30]);
    assert_eq!(placed(&[Some(10), None, Some(20)]), [10, 15, 20]);
    assert_eq!(placed(&[Some(10), None, None, None]), [10, 10 + STEP, 10 + 2 * STEP, 10 + 3 * STEP]);
    // No room between two: all are placed anew.
    assert_eq!(placed(&[Some(10), None, Some(11)]), [STEP, 2 * STEP, 3 * STEP]);
    for positions in [&[None, Some(5), Some(5), Some(1)][..], &[Some(3), Some(3), Some(3)][..]] {
        assert!(placed(positions).windows(2).all(|pair| pair[0] < pair[1]));
    }
}

#[test]
fn a_row_that_is_no_tab_is_left_out() {
    let (ctx, _) = host();
    change(&ctx, |tabs| tabs.push(tab("a", "https://a.example/")));
    let put = |id: &str, url: &str| db::batch(&ctx, NOTES, &[("INSERT INTO tabs VALUES (?1, ?2, '', 1, 0, 1)", json!([id, url]))]).unwrap();
    put("x y", "https://x.example/");
    put("x", "javascript:alert(1)");
    put("y", "file:///etc/passwd");
    put("z", "https://me:pw@z.example/");
    assert_eq!(ids(&load(&ctx)).len(), 2);
}
