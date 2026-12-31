import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type MenuEntry =
  | {
      type?: "item";
      id: string;
      label: string;
      hint?: string;
      disabled?: boolean;
      danger?: boolean;
      onSelect: () => void;
    }
  | MenuText
  | { type: "separator"; id: string };

/** A heading, or a line of text such as "Nothing here yet". */
interface MenuText {
  type: "label" | "note";
  id: string;
  label: string;
}

type TriggerProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> & {
  [data: `data-${string}`]: string | undefined;
};

export interface MenuProps {
  /** Attributes for the button that opens the menu. */
  trigger: TriggerProps;
  children: ReactNode;
  entries: MenuEntry[];
  align?: "start" | "end";
}

const EDGE = 8;

export function Menu({ trigger, children, entries, align = "start" }: MenuProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  return (
    <>
      <button
        {...trigger}
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </button>
      {open && button.current
        ? createPortal(
            <MenuList
              id={id}
              label={trigger["aria-label"]}
              anchor={button.current}
              align={align}
              entries={entries}
              onClose={(refocus) => {
                setOpen(false);

                if (refocus) button.current?.focus();
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function MenuList({
  id,
  label,
  anchor,
  align,
  entries,
  onClose,
}: {
  id: string;
  label?: string;
  anchor: HTMLElement;
  align: "start" | "end";
  entries: MenuEntry[];
  onClose: (refocus: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const close = useRef(onClose);

  useLayoutEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const node = list.current;

    if (!node) return;
    const at = anchor.getBoundingClientRect();
    const size = node.getBoundingClientRect();
    const left = align === "end" ? at.right - size.width : at.left;
    const below = at.bottom + 4;
    const above = at.top - 4 - size.height;
    const fits = below + size.height <= window.innerHeight - EDGE;
    node.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - size.width - EDGE))}px`;
    node.style.top = `${fits ? below : Math.max(EDGE, above)}px`;
    items(node)[0]?.focus({ preventScroll: true });
  }, [anchor, align]);

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node | null;

      if (!list.current?.contains(target) && !anchor.contains(target)) close.current(false);
    };

    // A click inside an iframe reaches this window only as lost focus.
    const lost = () => close.current(false);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", lost);
    window.addEventListener("resize", lost);

    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", lost);
      window.removeEventListener("resize", lost);
    };
  }, [anchor]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const node = list.current;

    if (!node) return;
    const all = items(node);
    const index = all.indexOf(document.activeElement as HTMLButtonElement);

    const to: Record<string, number> = {
      ArrowDown: (index + 1) % all.length,
      ArrowUp: (index - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    };

    if (event.key in to) all[to[event.key] ?? 0]?.focus();
    else if (event.key === "Escape" || event.key === "Tab") onClose(true);
    else if (event.key.length === 1 && event.key !== " ") {
      const now = Date.now();
      const { text, at } = typed.current;
      typed.current = {
        text: (now - at < 700 ? text : "") + event.key.toLowerCase(),
        at: now,
      };
      all.find((item) => item.textContent?.toLowerCase().startsWith(typed.current.text))?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={list}
      id={id}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className="mx-menu"
      onKeyDown={onKeyDown}
    >
      {entries.map((entry) => {
        if (entry.type === "separator") return <hr key={entry.id} className="mx-menu-sep" />;

        if (!("onSelect" in entry))
          return (
            <div key={entry.id} className={`mx-menu-${entry.type}`}>
              {entry.label}
            </div>
          );

        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={entry.danger ? "mx-menu-item is-danger" : "mx-menu-item"}
            disabled={entry.disabled}
            onPointerMove={(event) => event.currentTarget.focus()}
            onClick={() => {
              onClose(true);
              entry.onSelect();
            }}
          >
            <span>{entry.label}</span>
            {entry.hint ? <kbd>{entry.hint}</kbd> : null}
          </button>
        );
      })}
    </div>
  );
}

function items(node: HTMLElement) {
  return Array.from(node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled'));
}
