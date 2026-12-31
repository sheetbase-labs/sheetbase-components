export interface Note {
  id: string;
  title: string;
  place: string;
  body: string[];
  related: string[];
}

const topics: [title: string, place: string][] = [
  ["Soil after the flood", "North meadow"],
  ["Hedge survey", "Mill lane"],
  ["Barn owl boxes", "Old barn"],
  ["Pond levels", "Lower field"],
  ["Moth trap, first night", "Orchard"],
  ["Soil cores, second dig", "South meadow"],
];

export const notes: Note[] = topics.map(([title, place], index) => ({
  id: `N-${index + 1}`,
  title,
  place,
  body: Array.from(
    { length: 14 },
    (_, line) =>
      `${place}, entry ${line + 1}. The ground was walked from the gate to the far edge, and what was seen on the way was written down in the order it was seen.`,
  ),
  related: [1, 2].map((step) => `N-${((index + step) % topics.length) + 1}`),
}));

export function findNote(id: string) {
  return notes.find((note) => note.id === id);
}

export function relatedTo(note: Note) {
  return notes.filter((other) => note.related.includes(other.id));
}

export function search(words: string) {
  return notes.filter((note) => note.title.toLowerCase().includes(words.toLowerCase()));
}
