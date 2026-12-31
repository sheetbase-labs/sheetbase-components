import "@sheetbase-labs/sheetbase-multiplex/styles.css";
import "example-notes/styles.css";

import { Sidebar } from "example-notes";
import { notes } from "example-notes/data";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NextMultiplex } from "@sheetbase-labs/sheetbase-multiplex/next";
import { MultiplexBoot } from "@sheetbase-labs/sheetbase-multiplex/next/boot";

import { AppLink } from "./link";

export const metadata: Metadata = { title: "Field notes", icons: "data:," };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <MultiplexBoot />
      </head>
      <body>
        <div className="app">
          <div data-outside-panes>
            <Sidebar Link={AppLink} notes={notes} />
          </div>
          <NextMultiplex storageKey="field-notes">{children}</NextMultiplex>
        </div>
      </body>
    </html>
  );
}
