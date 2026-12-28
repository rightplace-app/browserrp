//! RightPlace for the tests: a real SQLite in memory, on one or more computers that have the
//! common database together.
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use rp_applet_guest::testing::{set_caller, set_op_handler};
use rp_applet_guest::{Caller, Ctx};
use rusqlite::{params_from_iter, types::Value as Sql, types::ValueRef, Connection};
use serde_json::{json, Value};

thread_local! {
    static CLOCK: Cell<i64> = const { Cell::new(1_000_000_000_000) };
    static DEVICE: Cell<usize> = const { Cell::new(0) };
    static ONLY_LOOKS: Cell<bool> = const { Cell::new(false) };
}

pub fn clock() -> i64 {
    CLOCK.with(|clock| {
        clock.set(clock.get() + 1);
        clock.get()
    })
}

/// The next calls come from this computer; `only_looks`: its person is a Viewer.
pub fn at(device: usize, only_looks: bool) {
    DEVICE.with(|now| now.set(device));
    ONLY_LOOKS.with(|now| now.set(only_looks));
}

pub type Seen = Rc<RefCell<Vec<(String, Value)>>>;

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
pub fn host() -> (Ctx, Seen) {
    at(0, false);
    let seen: Seen = Rc::default();
    let log = seen.clone();
    let mut bases: HashMap<String, (Connection, Vec<String>)> = HashMap::new();
    let mut stored: HashMap<String, Value> = HashMap::new();
    set_op_handler(move |op, p| {
        let device = DEVICE.with(Cell::get);
        if let Some(name) = p["database"].as_str() {
            let of = if name == "device" { format!("{name}{device}") } else { name.to_owned() };
            let (conn, done) = bases.entry(of).or_insert_with(|| (Connection::open_in_memory().unwrap(), Vec::new()));
            return Ok(match op {
                "resourceDb.migrate" => {
                    for one in p["migrations"].as_array().unwrap() {
                        let id = one["id"].as_str().unwrap().to_owned();
                        if !done.contains(&id) {
                            conn.execute_batch(one["sql"].as_str().unwrap()).unwrap();
                            done.push(id);
                        }
                    }
                    Value::Null
                }
                "resourceDb.batch" if name != "device" && ONLY_LOOKS.with(Cell::get) => return Err(("failed".into(), "resource_read_only".into())),
                "resourceDb.batch" => {
                    for one in p["statements"].as_array().unwrap() {
                        conn.execute(one["sql"].as_str().unwrap(), params_from_iter(args(&one["params"]))).unwrap();
                    }
                    Value::Null
                }
                _ => read(conn, p["sql"].as_str().unwrap(), &p["params"]),
            });
        }
        match op {
            "lock.acquire" => return Ok(json!({ "lockRef": "l" })),
            "storage.get" => return Ok(stored.get(&format!("{device}")).cloned().unwrap_or(Value::Null)),
            "storage.set" => {
                stored.insert(format!("{device}"), p["value"].clone());
                return Ok(Value::Null);
            }
            "resource.getConfig" => return Ok(json!({ "url": "https://start.example/" })),
            _ => {}
        }
        log.borrow_mut().push((op.to_owned(), p.clone()));
        Ok(Value::Null)
    });
    (Ctx::default(), seen)
}

pub fn as_person(id: &str, name: &str) {
    set_caller(Some(Caller { kind: "user".into(), name: name.into(), account_id: Some(id.into()), via: "page".into(), ..Default::default() }));
}
