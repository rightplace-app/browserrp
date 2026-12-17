# Browser

A web browser inside a project. Each Resource is one browser: it opens at the address you give
it and comes back to the page you were on. It is also a tool of every project ("Browser" in
RightPlace's tool list): a tab with no Resource that opens on an empty address field.

Applet id: `@rightplace/browser`. Resource type: `rightplace.browser.page`.

## How it works

The Applet is a page only: a toolbar (back, forward, reload or stop, address) over one web view.
It has no backend, no methods and no tools.

The web page is not drawn by the Applet. The Applet asks RightPlace for a view over an element of
its page (`ctx.sdk.browserView`, through `BrowserView` from `@rightplace/ui`), and RightPlace
places a native view there, inside the Applet's own area. The Applet is told the address, the
title and the loading state of its view. It cannot read or change the site. Any Applet can use
the same calls with the scopes `browser:create`, `browser:navigate` and `browser:control`;
see `apps/rightplace-applet-sdk/API.md` ("`ctx.sdk.browserView`") in `rightplace-project`.

Opened in the user's own browser it shows a notice instead of a site: there is no native view there.

## Layout

In-app layout: `page/` holds the page (`index.tsx` exports `mount`), built by RightPlace's kit.

| File | Holds |
| --- | --- |
| `page/BrowserPage.tsx` | Tab ownership, saving, sidebar actions, keyboard and fallback toolbar |
| `page/TabView.tsx` | One website tab's view and notices |
| `page/AddressBox.tsx` | The centred address box and its suggestions |
| `page/browser-host-sidebar.ts` | The pure sidebar model builder |
| `page/tabs.ts` | Pure tab state and suggestions |
| `page/address.ts` | What an address is, where a browser opens, what it remembers |
| `tests/*.test.ts` | Tests of the pure modules |

## What it keeps

Website tabs and the selected tab per Resource or tool tab, in the Applet's own state (`applet:state`),
under `tabs:<resourceId>`; nothing while RightPlace's browser session of this Applet is in private
mode. Its RightPlace tab is then named "Private browsing", because that name is saved too. The old `last-address` value is read only when no tabs were saved. Changing the Resource's
address in its settings makes the browser open there again with one tab.

The history is RightPlace's (Settings, Browser, Built-in Browser Sessions). The address box asks
`ctx.sdk.browserView.suggest` for it. Versions before 0.4.0 kept a history of their own under
`history:<resourceId>`; it is emptied when the browser opens.

## Not here yet

Find in page, zoom, bookmarks and the inspector. Each needs a call RightPlace does not offer to
Applets yet.

## Build and run

Needs a RightPlace Core that has `ctx.sdk.browserView` (the pane browser of 2026-12-14 and later).

```bash
RPRP="/Applications/RightPlace Core Internal.app/Contents/MacOS/rprp"
"$RPRP" app link --dir . --applet @rightplace/browser
"$RPRP" app build --dir .
"$RPRP" app status --dir .
```

Tests of the address rules: `pnpm install && pnpm test`.
