"use client";

import type { ComponentType, ReactNode } from "react";
/*
 * What the two example apps have in common: the notes, how they look, and the
 * editor. Everything about routing is in the apps themselves.
 */
import { useState } from "react";
import { usePendingEdit } from "@sheetbase-labs/sheetbase-multiplex";

import type { Note } from "./data";

export type LinkComponent = ComponentType<{ href: string; children: ReactNode }>;

export function Sidebar({ Link, notes }: { Link: LinkComponent; notes: Note[] }) {
  return (
    <nav className="sidebar" aria-label="App">
      <strong>Field notes</strong>
      <Link href="/">All notes</Link>
      <Link href="/search?q=soil">Search</Link>
      <span className="sidebar-label">Recent</span>
      {notes.slice(0, 3).map((note) => (
        <Link key={note.id} href={`/notes/${note.id}`}>
          {note.title}
        </Link>
      ))}
    </nav>
  );
}

export function NoteList({ Link, notes }: { Link: LinkComponent; notes: Note[] }) {
  return (
    <ul className="note-list">
      {notes.map((note) => (
        <li key={note.id}>
          <Link href={`/notes/${note.id}`}>{note.title}</Link>
          <span>{note.place}</span>
        </li>
      ))}
    </ul>
  );
}

export function NotePage({
  Link,
  note,
  related,
}: {
  Link: LinkComponent;
  note: Note;
  related: Note[];
}) {
  return (
    <main className="page">
      <h1 data-pane-title data-pane-identifier={note.id}>
        {note.title}
      </h1>
      <p className="lead">{note.place}</p>
      {note.body.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <h2>Related</h2>
      <NoteList Link={Link} notes={related} />
      <Remark />
    </main>
  );
}

/** Holds unsaved work, so leaving the page asks first. */
function Remark() {
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");

  usePendingEdit({
    dirty: draft !== saved,
    label: "Remark",
    save: async () => {
      setSaved(draft);

      return true;
    },
    discard: () => setDraft(saved),
  });

  return (
    <label className="remark">
      Remark
      <textarea rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <button type="button" disabled={draft === saved} onClick={() => setSaved(draft)}>
        Save
      </button>
    </label>
  );
}
