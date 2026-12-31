"use client";

import { NoteList } from "example-notes";
import { search } from "example-notes/data";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { AppLink } from "../link";

export default function Page() {
  return (
    <main className="page search">
      <h1 data-pane-title>Search</h1>
      <Suspense>
        <Results />
      </Suspense>
    </main>
  );
}

function Results() {
  const words = useSearchParams().get("q") ?? "";

  return (
    <>
      <input
        aria-label="Search notes"
        defaultValue={words}
        onChange={(event) =>
          window.history.replaceState(null, "", `?q=${encodeURIComponent(event.target.value)}`)
        }
      />
      <NoteList Link={AppLink} notes={search(words)} />
    </>
  );
}
