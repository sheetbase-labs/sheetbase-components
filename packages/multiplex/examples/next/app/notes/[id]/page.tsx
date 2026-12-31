import { NotePage } from "example-notes";
import { findNote, relatedTo } from "example-notes/data";
import { notFound } from "next/navigation";

import { AppLink } from "../../link";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: findNote((await params).id)?.title };
}

export default async function Page({ params }: Props) {
  const note = findNote((await params).id);

  if (!note) notFound();

  return <NotePage key={note.id} Link={AppLink} note={note} related={relatedTo(note)} />;
}
