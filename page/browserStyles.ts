// Injects the Browser Applet's small stylesheet once per webview. The Applet bundle has no
// CSS pipeline for the iframe tier, so the styles ship as a <style> tag (same pattern as
// RSS Feed's articleStyles).
const STYLE_ID = "browser-applet-styles";

const CSS = `
/* Held at the top, so it does not move as rows come and go. */
.comp-browser-applet__address-box {
  align-self: flex-start;
  margin-top: 12dvh;
  background: var(--popover);
}
.comp-browser-applet__new-tab {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  padding: clamp(24px, 12dvh, 120px) 24px 48px;
  background: var(--background);
}
.comp-browser-applet__new-tab-card {
  max-width: 640px;
  margin: 0 auto;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--popover);
  box-shadow: 0 24px 64px oklch(0 0 0 / 10%);
}
.comp-browser-applet__address-panel {
  display: flex;
  flex-direction: column;
  color: var(--popover-foreground);
}
.comp-browser-applet__address-field {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 56px;
  flex: none;
  padding: 0 16px;
}
.comp-browser-applet__address-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 1.15em;
}
.comp-browser-applet__address-input::placeholder {
  color: inherit;
  opacity: 0.7;
}
.comp-browser-applet__sites {
  display: flex;
  gap: 4px;
  flex: none;
  padding: 8px;
  border-top: 1px solid var(--header-border);
}
.comp-browser-applet__site {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  border-radius: 8px;
  cursor: pointer;
}
.comp-browser-applet__site-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.comp-browser-applet__suggestions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border-top: 1px solid var(--header-border);
}
.comp-browser-applet__suggestion {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 40px;
  gap: 12px;
  padding: 0 10px;
  border-radius: 8px;
  text-align: left;
  cursor: pointer;
}
.comp-browser-applet__site:hover,
.comp-browser-applet__suggestion:hover,
.comp-browser-applet__suggestion--highlighted {
  background: color-mix(in oklch, var(--foreground), transparent 92%);
}
.comp-browser-applet__site:focus-visible {
  outline: 2px solid var(--ring);
}
.comp-browser-applet__suggestion-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.comp-browser-applet__suggestion-address {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.7;
}
.comp-browser-applet__suggestion-note {
  flex: none;
  opacity: 0.7;
}
/* The bar for the website's width and zoom, and what lies beside a narrow website. */
.comp-browser-applet__beside { position: absolute; background: var(--muted); }
/* A tab spans the page and is drawn over the edges: only what it shows, the website or a notice, takes the pointer. */
.comp-browser-applet__tab-view { pointer-events: none; }
.comp-browser-applet__tab-view > * { pointer-events: auto; }
.comp-browser-applet__grip { position: absolute; display: grid; place-items: center; touch-action: none; }
.comp-browser-applet__grip::before { content: ""; border-radius: 3px; background: color-mix(in srgb, var(--foreground) 35%, transparent); }
.comp-browser-applet__grip:hover::before { background: var(--foreground); }
.comp-browser-applet__grip--left, .comp-browser-applet__grip--right { cursor: ew-resize; }
:is(.comp-browser-applet__grip--left, .comp-browser-applet__grip--right)::before { width: 5px; height: 48px; }
.comp-browser-applet__grip--top, .comp-browser-applet__grip--bottom { cursor: ns-resize; }
:is(.comp-browser-applet__grip--top, .comp-browser-applet__grip--bottom)::before { width: 48px; height: 5px; }
.comp-browser-applet__grip--corner { cursor: nwse-resize; }
.comp-browser-applet__grip--corner::before { width: 9px; height: 9px; }
.comp-browser-size { display: flex; flex: none; align-items: center; gap: 8px; min-width: 0; height: var(--toolbar-height); padding: 0 8px; overflow: hidden; border-bottom: .5px solid var(--header-border, var(--border)); background: var(--background); container-type: inline-size; }
.comp-browser-size__icon, .comp-browser-size__presets, .comp-browser-size__field, .comp-browser-size__close { flex: none; }
.comp-browser-size__field { display: flex; align-items: center; gap: 4px; }
.comp-browser-size__number { width: 52px; height: 24px; padding: 0 6px; text-align: right; }
.comp-browser-size__unit { color: var(--muted-foreground); }
.comp-browser-size__zoom { display: flex; flex: none; align-items: center; gap: 6px; }
.comp-browser-size__percent { min-width: 44px; height: 24px; padding: 0 6px; border-radius: 6px; color: var(--foreground); text-align: right; font-variant-numeric: tabular-nums; }
.comp-browser-size__percent:hover { background: color-mix(in srgb, var(--foreground) 10%, transparent); }
.comp-browser-size__slider { width: 120px; height: 16px; margin: 0; accent-color: var(--primary); }
.comp-browser-size__reset { display: grid; flex: none; place-items: center; width: 24px; height: 24px; border-radius: 6px; color: var(--foreground); }
.comp-browser-size__reset:hover { background: color-mix(in srgb, var(--foreground) 10%, transparent); }
.comp-browser-size__reset:disabled { background: none; opacity: .7; }
.comp-browser-devices { position: fixed; z-index: 100; padding: 4px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; background: var(--popover); color: var(--popover-foreground); box-shadow: 0 8px 24px oklch(0 0 0 / 22%); }
.comp-browser-devices__item { display: flex; align-items: center; gap: 6px; width: 100%; height: 28px; padding: 0 8px 0 4px; border-radius: 6px; text-align: left; }
.comp-browser-devices__item:hover, .comp-browser-devices__item:focus-visible { outline: none; background: color-mix(in srgb, var(--foreground) 10%, transparent); }
.comp-browser-devices__check { flex: none; }
.comp-browser-devices__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comp-browser-devices__size { flex: none; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
.comp-browser-size__space { flex: 1; min-width: 0; }
.comp-browser-size__old { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted-foreground); }
.comp-browser-size__lent { display: flex; flex: 0 1 auto; align-items: center; gap: 8px; min-width: 0; }
.comp-browser-size__lent-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container (max-width: 640px) { .comp-browser-size__icon, .comp-browser-size__lent-text, .comp-browser-size__slider { display: none; } }
/* "Back to mine" needs the room of the slider. */
@container (max-width: 760px) { .comp-browser-size:has(.comp-browser-size__lent) .comp-browser-size__slider, .comp-browser-size__lent-text { display: none; } }
.comp-browser-size__lent > button { flex: none; }
/* The way out of the bar is always there. */
@container (max-width: 470px) { .comp-browser-size__field, .comp-browser-size:has(.comp-browser-size__lent) .comp-browser-size__presets { display: none; } }
/* The small window beside a pin. */
.comp-note-popup { position: fixed; z-index: 40; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--border); border-radius: 12px; outline: none; background: var(--popover); color: var(--popover-foreground); box-shadow: 0 12px 32px oklch(0 0 0 / 28%); }
.comp-note-popup > .comp-page-notes__body { flex: 0 1 auto; }
.comp-note-popup__grip { position: absolute; z-index: 1; touch-action: none; }
.comp-note-popup__grip--wide { top: 12px; bottom: 12px; width: 5px; cursor: ew-resize; }
.comp-note-popup__grip--tall { left: 12px; right: 12px; bottom: 0; height: 7px; cursor: ns-resize; }
.comp-note-popup__grip--tall::after { content: ""; position: absolute; bottom: 2px; left: 50%; width: 32px; height: 3px; margin-left: -16px; border-radius: 3px; background: color-mix(in srgb, var(--foreground) 30%, transparent); }
.comp-note-popup__grip--tall:hover::after { background: color-mix(in srgb, var(--foreground) 65%, transparent); }
.comp-note-popup__grip--both { bottom: 0; width: 14px; height: 14px; }
.comp-note-popup__grip--right { right: 0; }
.comp-note-popup__grip--left { left: 0; }
.comp-note-popup__grip--both.comp-note-popup__grip--right { cursor: nwse-resize; }
.comp-note-popup__grip--both.comp-note-popup__grip--left { cursor: nesw-resize; }
/* The widget with bookmarks, logins and history. */
.comp-browser-library { position: absolute; inset: 0; display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: var(--background); color: var(--foreground); }
.comp-browser-library__top { display: flex; flex: none; flex-direction: column; gap: 8px; padding: 8px; }
.comp-browser-library__tabs { max-width: 100%; }
.comp-browser-library__search { position: relative; display: block; }
.comp-browser-library__search-icon { position: absolute; top: 50%; left: 8px; color: var(--muted-foreground); transform: translateY(-50%); pointer-events: none; }
.comp-browser-library__search-input { width: 100%; padding-left: 28px; }
.comp-browser-library__tools { display: flex; flex: none; align-items: center; gap: 6px; padding: 0 8px 6px; }
.comp-browser-library__keep { flex: 1; min-width: 0; }
.comp-browser-library__count { flex: 1; min-width: 0; padding-left: 4px; color: var(--muted-foreground); }
.comp-browser-library__problem { flex: none; margin: 0 8px 6px; }
.comp-browser-library__edit { display: flex; flex: none; flex-direction: column; gap: 6px; margin: 0 8px 8px; padding: 8px; border: 1px solid var(--border); border-radius: 8px; }
.comp-browser-library__edit-buttons { display: flex; justify-content: flex-end; gap: 6px; }
.comp-browser-library__list { flex: 1; min-height: 0; padding: 0 4px 8px; overflow-y: auto; }
/* Thousands of rows: those out of sight are not laid out. */
.comp-browser-library__row { display: flex; align-items: center; min-height: 28px; padding-right: 2px; border-radius: 6px; content-visibility: auto; contain-intrinsic-size: auto 30px; }
.comp-browser-library__row:hover { background: color-mix(in srgb, var(--foreground) 6%, transparent); }
.comp-browser-library__open { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; padding: 4px 4px 4px 6px; border-radius: 6px; text-align: left; }
.comp-browser-library__tip { flex: 1; min-width: 0; }
.comp-browser-library__icon { display: flex; flex: none; align-items: center; gap: 2px; color: var(--muted-foreground); }
.comp-browser-library__text { display: flex; flex: 1; flex-direction: column; min-width: 0; }
:is(.comp-browser-library__name, .comp-browser-library__small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.comp-browser-library__small { color: var(--muted-foreground); }
.comp-browser-library__end { height: 1px; }
.comp-page-notes__heading { padding: 10px 8px 2px; color: var(--muted-foreground); font-weight: 600; }
/* Page Notes, the widget in the right panel (180 to 450 px). */
.comp-page-notes { position: absolute; inset: 0; display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: var(--background); color: var(--foreground); }
.comp-page-notes__bar { display: flex; flex: none; align-items: center; gap: 4px; height: var(--toolbar-height); padding: 0 6px; border-bottom: .5px solid var(--header-border, var(--border)); }
.comp-page-notes__title { flex: 1; min-width: 0; padding: 0 6px; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.comp-page-notes__tools { display: flex; flex: none; }
.comp-page-notes__tool { display: grid; flex: none; place-items: center; width: 26px; height: 24px; border-radius: 6px; color: var(--muted-foreground); }
:is(.comp-page-notes__tool, .comp-page-notes__row, .comp-page-notes__resolved):hover { background: color-mix(in srgb, var(--foreground) 6%, transparent); }
.comp-page-notes__site { padding: 0 8px; }
.comp-page-notes__site-name { flex: 1; min-width: 0; }
.comp-page-notes__site-icon { display: grid; flex: none; place-items: center; width: 16px; height: 16px; }
.comp-page-notes__start { flex: none; padding: 8px 8px 0; }
.comp-page-notes__start > .comp-page-notes__add { width: 100%; height: 32px; font-weight: 600; }
.comp-page-notes__choosing-text { flex: 1 1 100%; font-weight: 600; }
.comp-page-notes__pins { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 8px; padding: 0 8px 8px; cursor: pointer; }
.comp-page-notes__robot { display: grid; flex: none; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--foreground) 12%, transparent); }
.comp-page-notes__row-head > .comp-page-notes__pin { margin-left: auto; }
.comp-page-notes__filters, .comp-page-notes__choosing { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px; }
.comp-page-notes__choosing { justify-content: flex-start; background: color-mix(in srgb, var(--primary) 12%, transparent); }
.comp-page-notes__resolved { height: 24px; padding: 0 8px; border-radius: 6px; color: var(--muted-foreground); }
.comp-page-notes__resolved--on { background: color-mix(in srgb, var(--foreground) 10%, transparent); color: var(--foreground); }
.comp-page-notes__body { display: flex; flex: 1; flex-direction: column; gap: 4px; min-height: 0; padding: 8px; overflow-y: auto; overflow-wrap: anywhere; }
.comp-page-notes__tool-notice { display: grid; justify-items: start; gap: 8px; padding: 16px 12px; }
.comp-page-notes__empty { padding: 16px 12px; color: var(--muted-foreground); }
.comp-page-notes__small { color: var(--muted-foreground); }
.comp-page-notes__problem, .comp-note-field__error { padding: 6px 8px; border-radius: 6px; background: color-mix(in srgb, var(--foreground) 8%, transparent); }
.comp-page-notes__row { display: flex; align-items: flex-start; width: 100%; padding: 0 4px 0 0; border-radius: 8px; }
.comp-page-notes__row-open { display: flex; flex: 1; gap: 8px; min-width: 0; padding: 8px 4px 8px 8px; border-radius: 8px; text-align: left; }
.comp-page-notes__row > :last-child { flex: none; margin-top: 6px; }
.comp-page-notes__pin { display: grid; flex: none; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 11px 11px 11px 3px; background: #2563eb; color: #fff; font-size: 12px; font-weight: 700; }
.comp-page-notes__row-text, .comp-page-notes__said-text { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.comp-page-notes__row-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.comp-page-notes__row-head > b { overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.comp-page-notes__row-head time { flex: none; white-space: nowrap; }
.comp-page-notes__row-body { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.comp-page-notes__quote { padding: 2px 0 2px 8px; border-left: 2px solid var(--border); color: var(--muted-foreground); }
.comp-page-notes__said { display: flex; gap: 8px; padding: 6px 0; }
.comp-page-notes__said-delete { margin-left: auto; }
.comp-page-notes__agent { flex: none; padding: 0 5px; border-radius: 4px; background: color-mix(in srgb, var(--foreground) 10%, transparent); font-size: 12px; }
.comp-page-notes__words { white-space: pre-wrap; }
.comp-page-notes__picture { display: block; align-self: flex-start; max-width: 100%; margin-top: 6px; padding: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 8px; background: color-mix(in srgb, var(--foreground) 6%, transparent); }
.comp-page-notes__picture:hover { border-color: var(--foreground); }
.comp-page-notes__picture img { display: block; width: auto; max-width: 100%; height: auto; max-height: 180px; }
.comp-page-notes__thumb { align-self: flex-start; max-width: 100%; max-height: 72px; margin-top: 6px; border: 1px solid var(--border); border-radius: 6px; }
.comp-page-notes__picture-none { display: flex; align-items: center; gap: 6px; padding: 8px 10px; }
.comp-note-picture__note { flex: 1; text-align: right; }
.comp-note-picture__body { display: grid; place-items: center; min-height: 120px; padding: 16px; overflow: auto; }
.comp-note-picture__body img { max-width: 100%; max-height: 75vh; object-fit: contain; }
.comp-page-notes__mention { border-radius: 4px; background: color-mix(in srgb, var(--primary) 16%, transparent); font-weight: 600; }
.comp-page-notes__link { text-decoration: underline; }
.comp-page-notes__lines { display: flex; flex-direction: column; gap: 12px; padding: 8px; }
.comp-page-notes__lines > i { height: 14px; border-radius: 4px; background: color-mix(in srgb, var(--foreground) 10%, transparent); }
.comp-note-field { position: relative; display: flex; flex-direction: column; gap: 6px; padding-top: 4px; }
.comp-note-field__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.comp-note-field__beside { margin-right: auto; }
.comp-note-field__people { max-height: 180px; padding: 4px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; background: var(--popover); color: var(--popover-foreground); }
.comp-note-field__person { padding: 5px 8px; border-radius: 6px; cursor: default; }
.comp-note-field__person--marked { background: color-mix(in srgb, var(--foreground) 10%, transparent); }
`;

export function injectBrowserStyles(): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById(STYLE_ID);
  if (existing) existing.remove();
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.appendChild(el);
}
