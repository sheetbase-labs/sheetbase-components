import { NoteList } from "example-notes";
import { notes } from "example-notes/data";

import { AppLink } from "./link";

export default function Home() {
  return (
    <main className="page">
      <h1 data-pane-title>All notes</h1>
      <NoteList Link={AppLink} notes={notes} />
    </main>
  );
}
