//! A note with a picture, on two computers of a shared Browser.
use super::*;
use crate::notes::{add_note, delete_note, list_notes, reply_to_note};
use crate::tests_host::{arrive, as_agent, as_person, at, host, world};
use rp_applet_guest::Ctx;

const PAGE: &str = "https://desk.example/chairs";
const SHOT: &str = "captures/note-20261229-101500-ab12cd34.webp";
const SMALL: &str = "data:image/webp;base64,AAAA";

fn picture(file: &str) -> Value {
    json!({ "file": file, "width": 300, "height": 200, "preview": SMALL })
}
fn has(device: usize, file: &str) -> bool {
    world(|world| world.files.contains(&(device, file.to_owned())))
}
fn put(device: usize, file: &str) {
    world(|world| world.files.insert((device, file.to_owned())));
}
fn add(ctx: &Ctx, file: &str) -> String {
    let added = add_note(ctx, json!({ "resourceId": "b", "page": PAGE, "body": "Too dark", "picture": picture(file) })).unwrap();
    added["id"].as_str().unwrap().to_owned()
}
fn notes(ctx: &Ctx) -> Value {
    list_notes(ctx, json!({ "resourceId": "b", "page": PAGE })).unwrap()["notes"].clone()
}
fn get(ctx: &Ctx, id: &Value) -> Value {
    get_picture(ctx, json!({ "resourceId": "b", "id": id })).unwrap()
}
fn carry(ctx: &Ctx) -> bool {
    carry_pictures(ctx, json!({ "resourceId": "b", "scheduleRef": "s" })).unwrap()["left"] == true
}
/// Passes until nothing is left, as the schedule runs them.
fn carried(ctx: &Ctx) {
    for _ in 0..5 {
        if !carry(ctx) { return; }
        arrive();
    }
    panic!("never done");
}

#[test]
fn the_small_picture_comes_with_the_note_and_the_original_when_it_is_enlarged() {
    let (ctx, seen) = host();
    as_person("ann", "Ann");
    put(0, SHOT);
    add(&ctx, SHOT);
    assert!(seen.borrow().iter().any(|(op, p)| op == "cron.registerMethod" && p["id"] == "pictures"));
    let shown = notes(&ctx)[0]["picture"].clone();
    assert_eq!((&shown["preview"], &shown["width"], &shown["bytes"]), (&json!(SMALL), &json!(300), &json!(1234)));
    assert_eq!(get(&ctx, &shown["id"]), json!({ "state": "here", "file": SHOT, "path": format!("/web/{SHOT}") }));

    // Another computer has the small one at once, and waits for the original until it is stored.
    at(1, false);
    as_person("ben", "Ben");
    assert_eq!(notes(&ctx)[0]["picture"]["preview"], SMALL);
    assert_eq!(get(&ctx, &shown["id"])["state"], "waiting");
    at(0, false);
    carried(&ctx);
    at(1, false);
    carried(&ctx);
    assert!(!has(1, SHOT), "nothing comes before somebody asks");
    assert_eq!(get(&ctx, &shown["id"])["state"], "coming");
    arrive();
    assert_eq!(get(&ctx, &shown["id"])["state"], "here");
    let said = seen.borrow().iter().map(|(_, p)| p.to_string()).collect::<String>() + &notes(&ctx).to_string() + &get(&ctx, &shown["id"]).to_string();
    assert!(!said.contains("SECRET"));
}

#[test]
fn a_deleted_note_takes_its_picture_from_every_computer() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    put(0, SHOT);
    let answer = "captures/note-20261229-111500-ab12cd35.webp";
    put(0, answer);
    let note = add(&ctx, SHOT);
    reply_to_note(&ctx, json!({ "resourceId": "b", "noteId": note, "body": "Now", "picture": picture(answer) })).unwrap();
    let id = notes(&ctx)[0]["picture"]["id"].clone();
    assert_eq!(notes(&ctx)[0]["replies"][0]["picture"]["preview"], SMALL);
    carried(&ctx);
    at(1, false);
    get(&ctx, &id);
    arrive();
    assert!(has(1, SHOT) && world(|world| world.stored.len()) == 2);
    delete_note(&ctx, json!({ "resourceId": "b", "id": note })).unwrap();
    carried(&ctx);
    assert!(!has(1, SHOT) && has(0, SHOT) && world(|world| world.stored.is_empty()));
    at(0, false);
    carried(&ctx);
    assert!(!has(0, SHOT) && !has(0, answer));
    assert_eq!(get_picture(&ctx, json!({ "resourceId": "b", "id": id })).unwrap_err().code.as_deref(), Some("picture_gone"));
}

#[test]
fn a_row_of_somebody_else_makes_no_computer_send_or_delete_a_file() {
    let (ctx, _) = host();
    as_person("ben", "Ben");
    at(1, false);
    let theirs = "captures/private.webp";
    put(1, theirs);
    add(&ctx, theirs);
    let note = notes(&ctx)[0]["id"].clone();
    // The same name lies on Ann's computer.
    at(0, false);
    put(0, theirs);
    assert!(!carry(&ctx) && world(|world| world.made) == 0);
    delete_note(&ctx, json!({ "resourceId": "b", "id": note })).unwrap();
    carried(&ctx);
    assert!(has(0, theirs));
}

#[test]
fn without_sync_the_picture_stays_here_and_nothing_goes_on_asking() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    world(|world| world.off = true);
    put(0, SHOT);
    add(&ctx, SHOT);
    assert!(!carry(&ctx));
    let id = notes(&ctx)[0]["picture"]["id"].clone();
    assert_eq!(get(&ctx, &id)["state"], "here");
    // Sync is switched on later.
    world(|world| world.off = false);
    carried(&ctx);
    assert_eq!(world(|world| world.stored.len()), 1);
}

#[test]
fn only_a_picture_of_this_browser_that_is_here_goes_with_a_note() {
    let (ctx, _) = host();
    as_person("ann", "Ann");
    put(0, SHOT);
    let refused = |picture: Value| add_note(&ctx, json!({ "resourceId": "b", "page": PAGE, "body": "x", "picture": picture })).is_err();
    for file in ["captures/../notes.db", "notes.db", "/etc/hosts", "captures/", "captures/a/b.webp", "captures/.hidden", "captures/note-gone.webp"] {
        assert!(refused(picture(file)), "{file}");
    }
    let mut odd = picture(SHOT);
    odd["preview"] = json!("https://elsewhere.example/a.webp");
    assert!(refused(odd));
    assert_eq!(notes(&ctx), json!([]));

    // Left before it was sent: the file goes. One that a note has stays.
    let discard = |file: &str| discard_picture(&ctx, json!({ "resourceId": "b", "file": file })).unwrap()["deleted"] == true;
    put(0, "captures/mine.webp");
    assert!(!discard("captures/mine.webp") && has(0, "captures/mine.webp"));
    assert!(discard(SHOT) && !has(0, SHOT));
    put(0, SHOT);
    add(&ctx, SHOT);
    assert!(!discard(SHOT) && has(0, SHOT));
    // An agent gets the file, not the letters of the small picture.
    as_agent();
    let shown = notes(&ctx)[0]["picture"].clone();
    assert!(shown["preview"].is_null() && get(&ctx, &shown["id"])["path"].is_string());
}
