/// <reference types="vite/client" />
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { Sidebar } from "example-notes";
import { notes } from "example-notes/data";
import appCss from "example-notes/styles.css?url";
import type { ReactNode } from "react";
import { useInPane } from "@sheetbase-labs/sheetbase-multiplex";
import multiplexCss from "@sheetbase-labs/sheetbase-multiplex/styles.css?url";
import { TanStackMultiplex } from "@sheetbase-labs/sheetbase-multiplex/tanstack";
import { AppLink } from "../link";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Field notes" },
    ],
    links: [
      { rel: "stylesheet", href: multiplexCss },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "data:," },
    ],
  }),
  shellComponent: Document,
  component: Root,
});

function Document({ children }: { children: ReactNode }) {
  // Every pane draws the root route too, and there is one document.
  if (useInPane()) return children;

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function Root() {
  if (useInPane()) return <Outlet />;

  return (
    <div className="app">
      <Sidebar Link={AppLink} notes={notes} />
      <TanStackMultiplex storageKey="field-notes">
        <Outlet />
      </TanStackMultiplex>
    </div>
  );
}
