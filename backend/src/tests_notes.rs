//! The methods against a real SQLite, with the person of each call.
use super::*;
use crate::tests_host::{as_person, host};
use rp_applet_guest::Ctx;

const PAGE: &str = "https://desk.example/chairs?utm_source=mail#top";

fn add(ctx: &Ctx, body: &str) -> String {
    let anchor = json!({ "path": "#buy", "text": "Buy now", "tag": "button", "x": 0.25, "y": 1 });
    let added = add_note(ctx, json!({ "resourceId": "b", "page": PAGE, "title": "Chairs", "anchor": anchor, "body": body })).unwrap();
    added["id"].as_str().unwrap().to_owned()
}

fn listed(ctx: &Ctx, page: &str) -> Value {
    list_notes(ctx, json!({ "resourceId": "b", "page": page })).unwrap()
}

#[test]
fn a_note_keeps_its_place_author_and_answers() {
    let (ctx, seen) = host();
    as_person("ann", "Ann");
    let first = add(&ctx, " Is this the price? ");
    as_person("ben", "Ben");
    let second = add(&ctx, "Another");
    reply_to_note(&ctx, json!({ "resourceId": "b", "noteId": first, "body": "Yes" })).unwrap();
    resolve_note(&ctx, json!({ "resourceId": "b", "noteId": first, "resolved": true })).unwrap();
    // The same page from another mail, without its fragment.
    let found = listed(&ctx, "https://desk.example/chairs?utm_source=other");
    assert_eq!(found["page"], "https://desk.example/chairs");
    let (newer, older) = (&found["notes"][0], &found["notes"][1]);
    assert_eq!((&newer["id"], &newer["number"], &older["number"]), (&json!(second), &json!(2), &json!(1)));
    assert_eq!(older["body"], "Is this the price?");
    assert_eq!(older["author"], json!({ "kind": "user", "accountId": "ann", "name": "Ann" }));
    assert_eq!((&older["replies"][0]["body"], &older["resolvedBy"]["name"]), (&json!("Yes"), &json!("Ben")));
    assert_eq!(older["anchor"]["text"], "Buy now");
    assert_eq!(listed(&ctx, "https://desk.example/tables")["notes"], json!([]));
    assert_eq!(list_notes(&ctx, json!({ "resourceId": "b" })).unwrap()["notes"].as_array().unwrap().len(), 2);
    assert_eq!(seen.borrow().iter().filter(|(op, _)| op == "eventEmit").count(), 4);
    delete_note(&ctx, json!({ "resourceId": "b", "id": first })).unwrap();
    assert_eq!(listed(&ctx, PAGE)["notes"].as_array().unwrap().len(), 1);
    assert!(reply_to_note(&ctx, json!({ "resourceId": "b", "noteId": first, "body": "?" })).is_err());
}

#[test]
fn a_note_remembers_how_wide_and_how_large_the_website_was() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    let part = json!({ "path": "#buy", "text": "Buy now", "tag": "button", "x": 0.25, "y": 1 });
    let mut kept = Vec::new();
    for (anchor, view) in [
        (part.clone(), json!({ "width": 390, "zoom": 125 })),
        (Value::Null, json!({ "width": 1440, "zoom": null })),
        (part.clone(), json!({ "width": 899, "height": 1253, "zoom": 68 })),
        (part.clone(), Value::Null),
    ] {
        add_note(&ctx, json!({ "resourceId": "b", "page": PAGE, "title": "Chairs", "anchor": anchor, "view": view, "body": "x" })).unwrap();
        let note = listed(&ctx, PAGE)["notes"][0].clone();
        assert_eq!((&note["anchor"]["path"], &note["view"]), (&anchor["path"], &view));
        assert!(note["anchor"].get("view").is_none(), "the part goes to RightPlace as it was given");
        kept.push(note["anchor"].is_null());
    }
    assert_eq!(kept, [false, true, false, false]);
    let area = |width: Value, height: Value| json!({ "path": "body", "text": "", "tag": "body", "x": 0.25, "y": 0.5, "width": width, "height": height });
    add_note(&ctx, json!({ "resourceId": "b", "page": PAGE, "anchor": area(json!(0.5), json!(0.125)), "body": "x" })).unwrap();
    assert_eq!(listed(&ctx, PAGE)["notes"][0]["anchor"], area(json!(0.5), json!(0.125)));
    for (width, height) in [(json!(0.5), Value::Null), (json!(2), json!(0.5)), (json!(0), json!(0.5))] {
        assert!(add_note(&ctx, json!({ "resourceId": "b", "page": PAGE, "anchor": area(width, height), "body": "x" })).is_err());
    }
    for view in [json!({}), json!({ "width": 10, "zoom": null }), json!({ "width": 390, "zoom": 9 }), json!({ "width": 390, "height": 9, "zoom": null }), json!("390")] {
        assert!(add_note(&ctx, json!({ "resourceId": "b", "page": PAGE, "anchor": null, "view": view, "body": "x" })).is_err(), "{view}");
    }
}

#[test]
fn what_is_no_note_is_refused() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    let refused = |key: &str, value: Value| {
        let mut params = json!({ "resourceId": "b", "page": PAGE, "title": "", "anchor": null, "body": "x" });
        params[key] = value;
        add_note(&ctx, params).is_err()
    };
    assert!(!refused("title", json!("Chairs")));
    assert!(refused("body", json!("  ")));
    assert!(refused("body", json!("x".repeat(10_001))));
    assert!(refused("page", json!("javascript:alert(1)")));
    assert!(refused("page", json!("https://me:secret@desk.example/")));
    assert!(refused("anchor", json!({ "path": "a", "text": "", "tag": "a", "x": 7, "y": 0 })));
}

#[test]
fn a_mention_is_told_once_to_the_one_who_is_named() {
    let (ctx, seen) = host();
    let told = |ctx: &Ctx| tell_mentions(ctx, json!({ "resourceId": "b" })).unwrap()["told"].as_i64().unwrap();
    as_person("ann", "Ann");
    let note = add(&ctx, "See [@Ben](mention:user/ben) and [@Ann](mention:user/ann)");
    assert_eq!(told(&ctx), 0, "nobody is told of their own note");
    as_person("ben", "Ben");
    assert_eq!((told(&ctx), told(&ctx)), (1, 0));
    let (_, notice) = seen.borrow().iter().find(|(op, _)| op == "notifications.put").cloned().unwrap();
    assert_eq!((&notice["title"], &notice["body"]), (&json!("Ann mentioned you on Chairs"), &json!("See @Ben and @Ann")));
    assert_eq!(notice["openUrl"], format!("rightplace://app/resource/b?item=note:{note}"));
    as_person("ann", "Ann");
    for _ in 0..9 {
        add(&ctx, "[@Ben](mention:user/ben)");
    }
    as_person("ben", "Ben");
    assert_eq!((told(&ctx), told(&ctx)), (4, 0), "five in ten minutes");
}

#[test]
fn a_link_to_a_note_shows_what_it_says() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    let id = add(&ctx, "[@Ben](mention:user/ben) look at this");
    let found = listed(&ctx, PAGE);
    assert_eq!((&found["me"], &found["notes"][0]["link"]), (&json!("ann"), &json!(format!("https://rightplace.app/open#/resource/b?item=note:{id}"))));
    let card = |item: String| link_card(&ctx, json!({ "resourceId": "b", "item": item })).unwrap();
    let shown = card(format!("note:{id}"));
    assert_eq!((&shown["title"], &shown["status"]["label"], &shown["text"]), (&json!("Chairs"), &json!("Open"), &json!("@Ben look at this")));
    assert_eq!(shown["facts"].as_array().unwrap().len(), 2);
    reply_to_note(&ctx, json!({ "resourceId": "b", "noteId": id, "body": "Yes" })).unwrap();
    resolve_note(&ctx, json!({ "resourceId": "b", "noteId": id })).unwrap();
    let shown = card(format!("note:{id}"));
    assert_eq!((&shown["status"]["label"], &shown["facts"][2]["value"]), (&json!("Resolved"), &json!("1")));
    assert_eq!(card("note:none".into()), Value::Null);
    assert_eq!(card("task:1".into()), Value::Null);
}

#[test]
fn the_card_is_as_large_for_everybody_as_somebody_made_it() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    assert_eq!(listed(&ctx, PAGE)["card"], Value::Null);
    size_note_card(&ctx, json!({ "resourceId": "b", "width": 420, "height": null })).unwrap();
    as_person("ben", "Ben");
    assert_eq!(listed(&ctx, PAGE)["card"], json!({ "width": 420, "height": null }));
    size_note_card(&ctx, json!({ "resourceId": "b", "width": 420, "height": 300 })).unwrap();
    assert_eq!(listed(&ctx, "https://desk.example/tables")["card"]["height"], 300);
    assert!(size_note_card(&ctx, json!({ "resourceId": "b", "width": 9000, "height": null })).is_err());
    assert_eq!(listed(&ctx, PAGE)["card"]["width"], 420);
}
