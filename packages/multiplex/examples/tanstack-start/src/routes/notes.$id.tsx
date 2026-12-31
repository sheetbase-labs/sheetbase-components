import { createFileRoute, notFound } from "@tanstack/react-router";
import { NotePage } from "example-notes";
import { findNote, relatedTo } from "example-notes/data";

import { AppLink } from "../link";

export const Route = createFileRoute("/notes/$id")({
  loader: ({ params }) => {
    const note = findNote(params.id);

    if (!note) throw notFound();

    return note;
  },
  component: function NoteRoute() {
    const note = Route.useLoaderData();

    return <NotePage key={note.id} Link={AppLink} note={note} related={relatedTo(note)} />;
  },
});
