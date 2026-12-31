import { createFileRoute } from "@tanstack/react-router";
import { NoteList } from "example-notes";
import { search } from "example-notes/data";

import { AppLink } from "../link";

export const Route = createFileRoute("/search")({
  validateSearch: (params): { q: string } => ({ q: String(params.q ?? "") }),
  component: function SearchRoute() {
    const { q } = Route.useSearch();
    const navigate = Route.useNavigate();

    return (
      <main className="page search">
        <h1 data-pane-title>Search</h1>
        <input
          aria-label="Search notes"
          value={q}
          onChange={(event) => navigate({ search: { q: event.target.value }, replace: true })}
        />
        <NoteList Link={AppLink} notes={search(q)} />
      </main>
    );
  },
});
