import type { ComponentType, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import type { Labels } from "../labels.js";
import type { PendingEdit } from "../pending-edits.js";
import { passesUnloadGuards, pendingEditsFor } from "../pending-edits.js";

export interface LeaveDialogProps {
  edits: PendingEdit[];
  labels: Labels;
  /** Saves every edit, then leaves if they were all saved. */
  onSave: () => Promise<void>;
  onDiscard: () => void;
  onCancel: () => void;
}

export function LeaveDialog({ edits, labels, onSave, onDiscard, onCancel }: LeaveDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="mx-leave"
      aria-label={labels.leaveTitle}
      onCancel={(event) => {
        event.preventDefault();

        if (!saving) onCancel();
      }}
    >
      <h2 data-embedded-page>{labels.leaveTitle}</h2>
      <p>{labels.leaveBody(edits.map((edit) => edit.label).join(", "))}</p>
      <div className="mx-leave-actions">
        <button type="button" disabled={saving} onClick={onCancel}>
          {labels.cancel}
        </button>
        <button type="button" disabled={saving} onClick={onDiscard}>
          {labels.discard}
        </button>
        <button
          type="button"
          className="is-main"
          disabled={saving}
          onClick={() => {
            setSaving(true);
            void onSave().finally(() => setSaving(false));
          }}
        >
          {labels.save}
        </button>
      </div>
    </dialog>
  );
}

interface Question {
  edits: PendingEdit[];
  answer: (leave: boolean) => void;
}

/**
 * Asks about unsaved work on the page in a pane. `mayLeave` resolves to true
 * when there is none, or once it has been saved or discarded.
 */
export function useLeaveQuestion(options: {
  paneId: string | null;
  labels: Labels;
  onRefused: () => void;
  Dialog?: ComponentType<LeaveDialogProps>;
}): { mayLeave: () => Promise<boolean>; dialog: ReactNode } {
  const { paneId, labels, Dialog = LeaveDialog } = options;
  const [question, setQuestion] = useState<Question | null>(null);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  });

  const open = useRef<Promise<boolean> | null>(null);

  const [mayLeave] = useState(() => () => {
    if (open.current) return open.current;

    if (!passesUnloadGuards()) {
      latest.current.onRefused();

      return Promise.resolve(false);
    }

    const edits = pendingEditsFor(paneId);

    if (edits.length === 0) return Promise.resolve(true);

    open.current = new Promise<boolean>((resolve) => {
      setQuestion({
        edits,
        answer: (leave) => {
          open.current = null;
          setQuestion(null);
          resolve(leave);
        },
      });
    });

    return open.current;
  });

  // A pane that goes away while asking answers for itself.
  const asked = useRef<Question | null>(null);

  useEffect(() => {
    asked.current = question;
  }, [question]);
  useEffect(() => () => asked.current?.answer(false), []);

  const dialog = question ? (
    <Dialog
      edits={question.edits}
      labels={labels}
      onSave={async () => {
        for (const edit of question.edits) if (!(await edit.save())) return;
        question.answer(true);
      }}
      onDiscard={() => {
        for (const edit of question.edits) edit.discard();
        question.answer(true);
      }}
      onCancel={() => question.answer(false)}
    />
  ) : null;

  return { mayLeave, dialog };
}
