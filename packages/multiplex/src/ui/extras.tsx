import { useEffect, useLayoutEffect, useRef } from "react";

import { linkOf, paneOf } from "../core/index.js";
import { LINK_MIME } from "../dom.js";
import type { PeekTarget } from "../links.js";
import { formatShortcut } from "../shortcuts.js";
import { useUi } from "./context.js";
import { Icon } from "./icons.js";

export function Shelf() {
  const { controller, snapshot, labels, rules } = useUi();
  const { shelf } = snapshot.workspace;

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: a place to drop links, each of which a key can pin too
    <aside
      className="mx-shelf"
      aria-label={labels.shelf}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(LINK_MIME)) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        controller.dropOnShelf(event.dataTransfer);
      }}
    >
      <div className="mx-shelf-h">
        <b>{labels.shelf}</b>
        <span className="mx-sp" />
        <button
          type="button"
          className="mx-act"
          aria-label={labels.hideShelf}
          onClick={controller.toggleShelf}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="mx-shelf-l">
        {shelf.map((item) => (
          <div key={item.id} className="mx-card">
            <div className="mx-card-h">
              {item.identifier ? <span className="mx-id">{item.identifier}</span> : null}
              <span className="mx-title">{item.title}</span>
              <span className="mx-sp" />
              <button
                type="button"
                className="mx-act"
                aria-label={labels.shelfRemove(item.title)}
                onClick={() => controller.unpin(item.id)}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
            <div className="mx-card-f">
              <span>{item.from ? labels.shelfFrom(item.from) : rules.kind(item.href).label}</span>
              <button type="button" onClick={() => controller.openFromShelf(item.id)}>
                {labels.shelfOpen}
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className={snapshot.dragging ? "mx-shelf-drop is-active" : "mx-shelf-drop"}>
        {labels.shelfDrop}
      </div>
    </aside>
  );
}

export function StatusBar() {
  const { controller, snapshot, labels, keymap } = useUi();
  const { tab } = controller;
  const link = linkOf(tab, tab.activeId);
  const driver = link && paneOf(tab, link.driverId);
  const pane = paneOf(tab, tab.activeId);

  const hints = [
    tab.panes.length > 1 && [keymap.focus[0], labels.statusFocus],
    [keymap["split-right"][0], labels.splitRight.toLowerCase()],
    !!pane?.trail.length && [keymap.back[0], labels.statusTrail],
    [keymap.peek[0], labels.statusPeek],
    [keymap["open-beside"][0], labels.openBeside.toLowerCase()],
  ].filter((hint): hint is [string, string] => !!hint && !!hint[0]);

  return (
    <footer className="mx-status">
      <span>
        <b>{tab.name}</b> · {tab.layoutId && !tab.dirty ? labels.layoutSaved : labels.layoutUnsaved}
      </span>
      {link && driver ? (
        <span className="mx-st-link" data-link={link.letter}>
          <i aria-hidden="true" />
          {labels.linkStatus(
            link.letter.toUpperCase(),
            driver.identifier ?? driver.title,
            link.followerIds.length,
          )}
        </span>
      ) : null}
      {snapshot.notice ? null : (
        <span className="mx-hints">
          {hints.map(([binding, label]) => (
            <span key={label} className="mx-hint">
              <kbd className="mx-kbd">{formatShortcut(binding)}</kbd>
              {label}
            </span>
          ))}
        </span>
      )}
    </footer>
  );
}

/** Outcomes, for an app that does not show them with its own toasts. */
export function NoticeLine() {
  const { snapshot } = useUi();
  const { notice } = snapshot;

  return (
    <div className="mx-notices" role="status">
      {notice ? <span className={`mx-notice is-${notice.kind}`}>{notice.message}</span> : null}
    </div>
  );
}

export function LinkHint() {
  const { controller, snapshot, labels } = useUi();

  if (!snapshot.hint) return null;

  return (
    <div className="mx-pill" role="presentation" style={snapshot.hint}>
      <span className="mx-kbd is-inv">{labels.keySpace}</span>
      {labels.hintPeek}
      <span className="mx-dotsep">·</span>
      <span className="mx-kbd is-inv">{controller.platform === "mac" ? "⌥" : "Alt"}</span>
      {labels.hintBeside}
    </div>
  );
}

const EDGE = 8;

export function PeekCard({ target }: { target: PeekTarget }) {
  const { controller, snapshot, slots, labels, rules, keymap } = useUi();
  const card = useRef<HTMLDialogElement>(null);
  const kind = rules.kind(target.href);

  const pinned = snapshot.workspace.shelf.some((item) => item.href === target.href);

  useLayoutEffect(() => {
    const node = card.current;

    if (!node) return;

    // The app's own summary may load later and make the card taller.
    const place = () => {
      const { width, height } = node.getBoundingClientRect();
      const { rect } = target;
      const below = rect.bottom + EDGE;
      const above = rect.top - EDGE - height;
      const most = window.innerHeight - EDGE - height;
      node.style.left = `${Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE))}px`;
      node.style.top = `${below > most && above >= EDGE ? above : Math.max(EDGE, Math.min(below, most))}px`;
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);

    return () => observer.disconnect();
  }, [target]);

  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      controller.closePeek();
      from?.focus();
    };

    const onPointer = (event: PointerEvent) => {
      if (!card.current?.contains(event.target as Node)) controller.closePeek();
    };

    // A click inside an iframe reaches this window only as lost focus.
    window.addEventListener("blur", controller.closePeek);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    card.current?.querySelector<HTMLElement>("[data-default]")?.focus();

    return () => {
      window.removeEventListener("blur", controller.closePeek);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [controller]);

  return (
    <dialog ref={card} open className="mx-peek" aria-label={labels.peek(target.title)}>
      <div className="mx-peek-h">
        <span className="mx-type">
          {(kind.icon as React.ReactNode) ?? <Icon name="page" size={16} />}
        </span>
        {target.identifier && target.identifier !== target.title ? (
          <span className="mx-id">{target.identifier}</span>
        ) : null}
        <span className="mx-title">{target.title}</span>
        <span className="mx-sp" />
        <button
          type="button"
          className="mx-act"
          aria-label={labels.close}
          onClick={controller.closePeek}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
      <div className="mx-peek-b">
        {slots.renderPeek?.(target) ?? <span>{kind.label}</span>}
        {target.from ? <span className="mx-peek-note">{labels.peekFrom(target.from)}</span> : null}
      </div>
      <div className="mx-peek-f">
        <button type="button" data-default onClick={() => controller.takePeek("beside")}>
          {labels.openBeside}
        </button>
        <button type="button" onClick={() => controller.takePeek("here")}>
          {labels.openHere}
        </button>
        <button type="button" disabled={pinned} onClick={() => controller.takePeek("pin")}>
          {labels.pin}
          <span className="mx-kbd">{formatShortcut(keymap.pin[0])}</span>
        </button>
      </div>
    </dialog>
  );
}
