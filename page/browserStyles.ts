// Injects the Browser Applet's small stylesheet once per webview. The Applet bundle has no
// CSS pipeline for the iframe tier, so the styles ship as a <style> tag (same pattern as
// RSS Feed's articleStyles).
const STYLE_ID = "browser-applet-styles";

const CSS = `
.comp-browser-applet__address-box {
  transform: translateY(-20vh);
}
.comp-browser-applet__address-box-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
}
.comp-browser-applet__suggestions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 320px;
  overflow-y: auto;
}
.comp-browser-applet__suggestion {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  gap: 1px;
  padding: 6px 8px;
  border-radius: 6px;
  text-align: left;
  background: transparent;
  cursor: pointer;
}
.comp-browser-applet__suggestion:hover,
.comp-browser-applet__suggestion--highlighted {
  background: color-mix(in oklch, var(--foreground), transparent 94%);
}
.comp-browser-applet__suggestion-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
}
.comp-browser-applet__suggestion-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.comp-browser-applet__suggestion-kind,
.comp-browser-applet__suggestion-host {
  opacity: 0.7;
}
.comp-browser-applet__suggestion-host {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
