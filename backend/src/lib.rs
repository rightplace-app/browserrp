//! `@rightplace/browser` methods in Rust (profile `portable-wasm-v1`).
//!
//! Design: rightplace-project `docs/proposals/2026-12-17-browser-agent-surface.md`.
//! This module is the one owner of a Browser's saved tab list (decision D1): the page
//! loads and saves through it, and an agent changes the list whether or not the page is
//! open. An open page re-reads after a `:write` method (`ctx.sdk.dataChanges`).

mod address;
mod db;
mod notes;
mod pages;
mod pictures;
mod store;
mod tabs;
#[cfg(test)]
mod tests_host;

use rp_applet_guest::{Ctx, MethodError};
use serde_json::Value;
use notes::{add_note, delete_note, link_card, list_notes, reply_to_note, resolve_note, size_note_card, tell_mentions};
use pages::{act_on_tab, capture_tab, finish_hand_off, hand_off_tab, read_tab, read_tabs};
use pictures::{carry_pictures, discard_picture, get_picture};
use tabs::{close_tabs, keep_tab, list_tabs, load_tabs, open_tabs, save_tabs};

rp_applet_guest::methods! {
    listTabs => list_tabs,
    openTabs => open_tabs,
    closeTabs => close_tabs,
    readTab => read_tab,
    readTabs => read_tabs,
    actOnTab => act_on_tab,
    captureTab => capture_tab,
    handOffTab => hand_off_tab,
    finishHandOff => finish_hand_off,
    loadTabs => load_tabs,
    saveTabs => save_tabs,
    keepTab => keep_tab,
    listNotes => list_notes,
    linkCard => link_card,
    addNote => add_note,
    replyToNote => reply_to_note,
    resolveNote => resolve_note,
    deleteNote => delete_note,
    sizeNoteCard => size_note_card,
    tellMentions => tell_mentions,
    getPicture => get_picture,
    discardPicture => discard_picture,
    carryPictures => carry_pictures,
}

pub(crate) type MethodResult = Result<Value, MethodError>;

pub(crate) fn text<'a>(params: &'a Value, key: &str) -> Option<&'a str> {
    params.get(key).and_then(Value::as_str).filter(|value| !value.is_empty())
}

pub(crate) fn resource_id(params: &Value) -> Result<&str, MethodError> {
    text(params, "resourceId").ok_or_else(|| MethodError::invalid("resourceId is required"))
}

/// The host a method runs on.
pub(crate) type Host<'a> = &'a Ctx;
