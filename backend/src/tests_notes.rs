//! The methods against a real SQLite, with the person of each call.
use super::*;
use rp_applet_guest::testing::{set_caller, set_op_handler};
use rp_applet_guest::{Caller, Ctx};
use rusqlite::{params_from_iter, types::Value as Sql, types::ValueRef, Connection};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

thread_local!(static CLOCK: Cell<i64> = const { Cell::new(1_000_000_000_000) });
pub(super) fn clock() -> i64 {
    CLOCK.with(|clock| {
        clock.set(clock.get() + 1);
        clock.get()
    })
}

const PAGE: &str = "https://desk.example/chairs?utm_source=mail#top";

type Seen = Rc<RefCell<Vec<(String, Value)>>>;

fn args(params: &Value) -> Vec<Sql> {
    let scalar = |value: &Value| match value {
        Value::Null => Sql::Null,
        Value::Number(n) => Sql::Integer(n.as_i64().unwrap()),
        Value::String(text) => Sql::Text(text.clone()),
        other => panic!("not a scalar: {other}"),
    };
    params.as_array().unwrap().iter().map(scalar).collect()
}

fn read(conn: &Connection, sql: &str, params: &Value) -> Value {
    let mut statement = conn.prepare(sql).unwrap();
    let names: Vec<String> = statement.column_names().into_iter().map(str::to_owned).collect();
    let rows = statement
        .query_map(params_from_iter(args(params)), |row| {
            let mut out = serde_json::Map::new();
            for (at, name) in names.iter().enumerate() {
                let value = match row.get_ref(at)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(n) => json!(n),
                    ValueRef::Text(text) => json!(String::from_utf8_lossy(text)),
                    _ => panic!("a value of another kind"),
                };
                out.insert(name.clone(), value);
            }
            Ok(Value::Object(out))
        })
        .unwrap();
    Value::Array(rows.map(Result::unwrap).collect())
}

/// RightPlace, with its databases in memory. What else it was asked is in the answer.
fn host() -> (Ctx, Seen) {
    let seen: Seen = Rc::default();
    let log = seen.clone();
    let mut bases: HashMap<String, Connection> = HashMap::new();
    set_op_handler(move |op, p| {
        if let Some(name) = p["database"].as_str() {
            let conn = bases.entry(name.to_owned()).or_insert_with(|| Connection::open_in_memory().unwrap());
            return Ok(match op {
                "resourceDb.migrate" => {
                    if read(conn, "SELECT name FROM sqlite_master", &json!([])) == json!([]) {
                        conn.execute_batch(p["migrations"][0]["sql"].as_str().unwrap()).unwrap();
                    }
                    Value::Null
                }
                "resourceDb.batch" => {
                    for one in p["statements"].as_array().unwrap() {
                        conn.execute(one["sql"].as_str().unwrap(), params_from_iter(args(&one["params"]))).unwrap();
                    }
                    Value::Null
                }
                _ => read(conn, p["sql"].as_str().unwrap(), &p["params"]),
            });
        }
        if op == "lock.acquire" {
            return Ok(json!({ "lockRef": "l" }));
        }
        log.borrow_mut().push((op.to_owned(), p.clone()));
        Ok(Value::Null)
    });
    (Ctx::default(), seen)
}

fn as_person(id: &str, name: &str) {
    set_caller(Some(Caller { kind: "user".into(), name: name.into(), account_id: Some(id.into()), via: "page".into(), ..Default::default() }));
}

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
