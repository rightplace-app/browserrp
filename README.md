# Browser

A web browser inside a project. Each Resource is one browser: it opens at the address you give
it and comes back to the page you were on. It is also a tool of every project ("Browser" in
RightPlace's tool list): a tab with no Resource that opens on an empty address field.

Applet id: `@rightplace/browser`. Resource type: `rightplace.browser.page`.

## How it works

The page (`page/`) is a set of website tabs over native web views, with an address panel. The
backend (`backend/`, Rust) keeps the saved list of tabs and holds the tools with which agents work:

| Tools | What they do |
| --- | --- |
| `listTabs`, `openTabs`, `closeTabs` | The saved tabs, whether the page is open or not |
| `readTab`, `readTabs`, `captureTab` | Read or picture pages, after the person allows it once per browser |
| `actOnTab` | Click, type and move around, after the person allows it once per site |
| `handOffTab` | Give a tab to the person: a sign-in, a code, a payment |
| `listNotes`, `addNote`, `replyToNote`, `resolveNote` | The notes on pages (Page Notes). Deleting one is left to the person |

How agents use them is in `skills/`. Password, code and card fields are neither read nor filled.

The web page is not drawn by the Applet. The Applet asks RightPlace for a view over an element of
its page (`ctx.sdk.browserView`, through `BrowserView` from `@rightplace/ui`), and RightPlace
places a native view there, inside the Applet's own area. The Applet is told the address, the
title and the loading state of its view. The page cannot read or change the site; the tools do that
through RightPlace (`browserView.*` operations), which asks the person. Any Applet can use
the same calls with the scopes `browser:create`, `browser:navigate` and `browser:control`;
see `apps/rightplace-applet-sdk/API.md` ("`ctx.sdk.browserView`") in `rightplace-project`.

Opened in the user's own browser it shows a notice instead of a site: there is no native view there.

## Layout

In-app layout: `page/` holds the page (`index.tsx` exports `mount`), built by RightPlace's kit.

| File | Holds |
| --- | --- |
| `page/BrowserPage.tsx` | Tab ownership, saving, sidebar actions, keyboard and fallback toolbar |
| `page/TabView.tsx` | One website tab's view and notices |
| `page/BrowserSettings.tsx` | The "Browser" section in the settings window: buttons that open RightPlace's own windows |
| `page/notes/` | Page Notes: the widget in the right panel, the pins on a page and the conversation over one (`card.ts`: drawn by RightPlace on the website itself, so it moves with the page), the link between both |
| `page/size.ts`, `page/SizeBar.tsx`, `page/SizeFrame.tsx` | How large a website is laid out, how it is made smaller in proportion, and the edges to drag |
| `page/AddressBox.tsx` | The centred address box and its suggestions |
| `page/browser-host-sidebar.ts` | The pure sidebar model builder |
| `page/tabs.ts` | Pure tab state and suggestions |
| `page/presence.ts` | Who is at which tab's website now |
| `page/address.ts` | What an address is, where a browser opens, what it remembers |
| `tests/*.test.ts` | Tests of the pure modules |

## What it keeps

The tabs of a Resource are common: everybody who uses the Browser has the same list, a row for each tab in the
table `tabs` of the database `notes`, with the address it was opened with. Where a person is in a tab, which tab
they show and what an agent asked them for stays in the Resource's own storage on their computer (key `tabs`).
"Keep this page for everyone" makes the page a person is at the tab's address for all. Only its person has an
empty tab, one on `localhost`, one whose address holds a sign-in, and every tab somebody opens who may only look.
While somebody else is on a tab's website, their picture stands on that tab; that is never stored
(`ctx.sdk.ephemeral`, stream `tabs`).

The tabs of a tool tab stay in the Applet's state (`applet:state`), under `tabs:<id>`. Nothing is kept while
RightPlace's browser session of this Applet is in private mode; its RightPlace tab is then named "Private
browsing", because that name is saved too. A changed address in the Resource's settings opens in a tab of its own.

The history is RightPlace's (Settings, Browser, Built-in Browser Sessions). The address box asks
`ctx.sdk.browserView.suggest` for it. Versions before 0.4.0 kept a history of their own under
`history:<resourceId>`; it is emptied when the browser opens.

Page Notes are in two databases of the Resource: `notes` (the notes and their replies, beside the tabs) and `device` (of this
computer only: which mentions it already told the person of). An address is kept without its fragment and
without tracking or secret-looking parameters. A Browser tab with no Resource keeps no notes.

The page gives RightPlace the pins and the card with the conversation, and shows a small window of its own for a note without a pin; the widget lists the notes and tells the page which one is
open. A note left while a width was chosen keeps it, with the height and the zoom (`view`, stored beside its part in the column `anchor`): its pin stands only
about that width, and opening the note shows the website so again. At full width a note keeps nothing and stands at every width.

A note is also a data type, `@rightplace/browser:page-note` (`applet.json` `dataTypes`): a row of the list can be dragged
onto an Applet that takes it, or takes Markdown. Its value says where the note is; `link` opens the Browser at it, and
RightPlace shows a card for such a link (`linkCard`).

## Not here yet

Printing, a reload past what the site kept, bookmarks and the inspector. Each needs a call RightPlace does not offer to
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
