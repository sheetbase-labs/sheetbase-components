# Sheetbase multiplex

Split panes, tabs and saved layouts for the pages your React app already has.
Someone reading a list can Alt-click a row and get that record beside it, keep
both in view, link them so they scroll together, and find it all as it was after
a reload. Your routes do not change.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/workspace-dark.png">
  <img alt="An app with a list in one pane and two of its notes beside it" src="docs/workspace-light.png">
</picture>

- Works with **TanStack Router**, **TanStack Start** and **Next** (App Router).
- No runtime dependencies. React 19.
- With one pane, the app looks and works as it did before.

## Set up

Install it from its [release](https://github.com/sheetbase-labs/sheetbase-components/releases),
which needs no account or token:

```sh
npm install https://github.com/sheetbase-labs/sheetbase-components/releases/download/v0.13.2/sheetbase-labs-sheetbase-multiplex-0.13.2.tgz
```

pnpm, Yarn and Bun take the same link. To update, install the link of a newer
release. Projects that already read `@sheetbase-labs` from GitHub Packages can
install `@sheetbase-labs/sheetbase-multiplex` from there instead.

### TanStack Router and Start

Put `TanStackMultiplex` round the outlet in your root route. Every pane draws the
same route tree, root included, so the root draws only the outlet when it is
inside one.

```tsx
// routes/__root.tsx
import '@sheetbase-labs/sheetbase-multiplex/styles.css'
import { useInPane } from '@sheetbase-labs/sheetbase-multiplex'
import { TanStackMultiplex } from '@sheetbase-labs/sheetbase-multiplex/tanstack'

function Root() {
  if (useInPane()) return <Outlet />

  return (
    <div className="app">
      <Sidebar />
      <TanStackMultiplex storageKey="my-app">
        <Outlet />
      </TanStackMultiplex>
    </div>
  )
}
```

With Start, do the same in `shellComponent`: `if (useInPane()) return children`
before the `<html>`.

Each pane gets a copy of your router with its own history, sharing your routes
and context. If you build your router with something a copy cannot share, make the
pane's yourself with `createPaneRouter`.

### Next

Put `MultiplexBoot` first in the `<head>` and `NextMultiplex` round `children`.
Mark your own header and sidebar with `data-outside-panes`.

```tsx
// app/layout.tsx
import '@sheetbase-labs/sheetbase-multiplex/styles.css'
import { NextMultiplex } from '@sheetbase-labs/sheetbase-multiplex/next'
import { MultiplexBoot } from '@sheetbase-labs/sheetbase-multiplex/next/boot'

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <MultiplexBoot />
      </head>
      <body>
        <div className="app">
          <div data-outside-panes>
            <Sidebar />
          </div>
          <NextMultiplex storageKey="my-app">{children}</NextMultiplex>
        </div>
      </body>
    </html>
  )
}
```

Next allows one router per page load. So the first pane holds the page Next
renders, and **each further pane is an iframe** on your own app. Links, Back,
unsaved work, scrolling and keys work the same in both, but it does mean:

- Your app must allow itself to be framed. `X-Frame-Options: DENY` or
  `frame-ancestors 'none'` stops it; `SAMEORIGIN` and `'self'` are fine.
- Client state, such as a query cache or a React context, is separate in each
  further pane. State on the server and in cookies is shared.
- With a content security policy that uses nonces, pass one:
  `<MultiplexBoot nonce={nonce} />`.
- Set `basePath` on `NextMultiplex` if your app has one.

The Pages Router is not supported.

### The space it needs

The workspace fills its parent, so the parent needs a height, such as
`height: 100dvh` on a grid or flex layout. Panes scroll, not the window.

## What people can do

|                                |                                                         |
| ------------------------------ | ------------------------------------------------------- |
| Open a link beside, or below   | Alt-click, Alt+Shift-click, or drag it to a pane's edge |
| The same for the link in focus | Alt+Enter, Alt+Shift+Enter                              |
| Peek at a link                 | Space, or touch and hold                                |
| Keep a page on the shelf       | P while peeking, or the pin on a pane                   |
| Split right, below             | Ctrl+\\, Ctrl+Shift+\\                                  |
| Go to a pane                   | Ctrl+1 to Ctrl+9                                        |
| Maximise, link, close a pane   | Ctrl+Shift+Enter, Ctrl+L, Alt+W                         |
| Back and Forward in a pane     | Ctrl+[, Ctrl+], or the browser's own                    |
| New tab, next tab, save layout | Alt+T, Alt+N, Ctrl+S                                    |

On a Mac, Ctrl is ⌘. Other clicks stay as the browser has them. Below 900px one
pane shows at a time, with buttons to switch.

## Your pages in panes

**Titles.** A pane shows the page's first `<h1>`. Put `data-pane-title` on another
element to use that instead, and `data-pane-identifier="N-12"` to show an ID.
Links or `aria-current="page"` inside `data-pane-crumbs` become the pane's path.

**Unsaved work.** Closing a pane or following a link then asks to save, discard or
stay:

```tsx
usePendingEdit({
  dirty: draft !== saved,
  label: 'Description',
  save: async () => {
    await saveDraft()
    return true // false keeps the page open
  },
  discard: () => setDraft(saved),
})
```

`beforeunload` handlers and TanStack's `useBlocker` are asked too.

**Rows that are not links.** `useOpenOnClick(navigate)` gives a click handler that
opens beside with Alt and calls `navigate` otherwise.

**From anywhere.** `openInMultiplex(href, { beside: true })` opens a page from a
command palette or a toast. `useFocusedHref()` is the page to mark as current in
your sidebar. Call `await requestLeave()` before signing out.

## Options

Both adapters take the same props.

| Prop                      |                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `storageKey`              | Where the panes are kept. Include the user: `` `app:${user.id}` ``                                                                        |
| `accepts`                 | `(url) => boolean`: which pages may open in panes. Keep out sign-in and sign-out. All but `/api` by default                               |
| `kind`                    | `(href) => ({ key, label, icon, record })`: a page's icon and name, and whether it is one record or a list. Only records can be peeked at |
| `title`                   | `(href) => string`: the title until the page gives one                                                                                    |
| `homeHref`                | The page a new tab opens on                                                                                                               |
| `alwaysShowBar`           | Shows the bars with a single pane too                                                                                                     |
| `labels`, `shortcuts`     | Your words and your keys. `false` turns a shortcut off                                                                                    |
| `paneActions`, `paneMenu` | Buttons and menu entries for each pane                                                                                                    |
| `renderPeek`              | What a peek card says about a link                                                                                                        |
| `describePane`            | Makes one pane the main one, and others read-only or badged. The page reads it with `usePaneContext()`                                    |
| `editable`                | `(href) => boolean`: pages that take over as the main pane when opened                                                                    |
| `sharedLayouts`           | Layouts your server keeps for a team                                                                                                      |
| `centreDrop`              | Something to do with a link dropped on the middle of a pane                                                                               |
| `onNotice`                | Shows messages in your own toasts                                                                                                         |
| `components`              | Your own `Menu` and `LeaveDialog`                                                                                                         |
| `ref`                     | `open`, `compose`, `requestLeave` and `getState`                                                                                          |

Define functions and objects outside the component, or memoise them. In Next they
must come from a client component, since a server one cannot pass functions.

## Colours

The workspace uses your shadcn/ui variables if you have them (`--background`,
`--border`, `--primary` and so on, as whole colours), and otherwise follows
`color-scheme`. Set any of these to change it:

```css
:root {
  --multiplex-surface: #fff;
  --multiplex-bar: #f5f5f5;
  --multiplex-hover: #efefef;
  --multiplex-line: #e2e2e2;
  --multiplex-text: #1a1a1a;
  --multiplex-muted: #666;
  --multiplex-accent: #2459c9;
  --multiplex-on-accent: #fff;
}
```

## Another router

`Multiplex` is the workspace without a router. Give it a `router` that reads and
writes the address bar and a `renderPage` that draws one pane; `src/tanstack.tsx`
is the shorter of the two to start from. `@sheetbase-labs/sheetbase-multiplex/core` has the state
and its changes as plain functions, without React.

## Working on it

From `packages/multiplex`, after `bun install` at the root:

```sh
bun run test
bun run build:examples
bunx playwright install chromium && bun run test:e2e
```

`examples/tanstack-start` and `examples/next` are the same small app. The browser
tests run every journey on both, as built for production.

## Licence

[AGPL-3.0-or-later](LICENSE). If you change this package or build it into an app
that people use over a network, the licence asks you to offer them the source.
