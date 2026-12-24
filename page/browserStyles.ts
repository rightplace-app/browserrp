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
