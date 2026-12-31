import { useEffect, useRef, useState } from "react";
import type { LayoutPreset, WorkspaceTab } from "../core/index.js";
import { detectPreset, listPaneIds } from "../core/index.js";
import { formatShortcut } from "../shortcuts.js";
import { useUi } from "./context.js";
import { Icon } from "./icons.js";
import type { MenuEntry } from "./menu.js";
import { Menu as PlainMenu } from "./menu.js";

const GLYPHS: Record<LayoutPreset, string> = {
  single: "",
  "columns-2": "M7 2.5v9",
  "columns-3": "M5.2 2.5v9M8.8 2.5v9",
  "primary-context": "M8.5 2.5v9M8.5 7h4",
  "rows-2": "M1.5 7h11",
};

function LayoutGlyph({ preset }: { preset: LayoutPreset }) {
  return (
    <svg
      className="mx-glyph"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      aria-hidden="true"
    >
      <rect x="1.5" y="2.5" width="11" height="9" rx="1.5" />
      {GLYPHS[preset] ? <path d={GLYPHS[preset]} /> : null}
    </svg>
  );
}

const withKey = (label: string, binding?: string) =>
  binding ? `${label} (${formatShortcut(binding)})` : label;

export function WorkspaceBar() {
  const { controller, snapshot, labels, keymap } = useUi();
  const { workspace } = snapshot;
  const { tab } = controller;
  /** The tab being named, and whether that also saves its layout. */
  const [naming, setNaming] = useState<{ id: string; save: boolean } | null>(null);

  return (
    <div className="mx-wsbar" role="toolbar" aria-label={labels.toolbar}>
      <div className="mx-tabs" role="tablist" aria-label={labels.tabs}>
        {workspace.tabs.map((entry) => (
          <Tab
            key={entry.id}
            tab={entry}
            active={entry.id === tab.id}
            closable={workspace.tabs.length > 1}
            naming={naming?.id === entry.id ? naming : null}
            onRename={() => setNaming({ id: entry.id, save: false })}
            onNamed={(name) => {
              const saving = naming?.save;
              setNaming(null);

              if (!name) return;
              controller.renameTab(entry.id, name);

              if (saving) controller.saveLayout(name);
            }}
          />
        ))}
      </div>
      <div className="mx-wsl">
        <button
          type="button"
          className="mx-ib"
          aria-label={labels.newTab}
          title={withKey(labels.newTab, keymap["tab-new"][0])}
          onClick={controller.addTab}
        >
          <Icon name="plus" />
        </button>
        <LayoutMenu />
      </div>
      <PaneChips />
      <div className="mx-wsr">
        <Presets />
        <span className="mx-vsep" aria-hidden="true" />
        <button
          type="button"
          className="mx-ib"
          aria-pressed={workspace.shelfOpen}
          aria-label={workspace.shelfOpen ? labels.hideShelf : labels.showShelf}
          onClick={controller.toggleShelf}
        >
          <Icon name="shelf" />
          <span className="mx-opt">{labels.shelf}</span>
          {workspace.shelf.length > 0 ? (
            <span className="mx-count">{workspace.shelf.length}</span>
          ) : null}
        </button>
        <button
          type="button"
          className="mx-ib mx-opt"
          title={withKey(labels.saveLayout, keymap.save[0])}
          onClick={() =>
            tab.layoutId ? controller.saveLayout() : setNaming({ id: tab.id, save: true })
          }
        >
          {labels.saveLayout}
        </button>
      </div>
    </div>
  );
}

function Tab({
  tab,
  active,
  closable,
  naming,
  onRename,
  onNamed,
}: {
  tab: WorkspaceTab;
  active: boolean;
  closable: boolean;
  naming: { save: boolean } | null;
  onRename: () => void;
  onNamed: (name: string | null) => void;
}) {
  const { controller, labels } = useUi();

  return (
    <div className={active ? "mx-tab is-active" : "mx-tab"}>
      {naming ? (
        <NameInput
          initial={tab.name}
          label={naming.save ? labels.nameLayout : labels.tabName}
          onDone={onNamed}
        />
      ) : (
        <button
          type="button"
          role="tab"
          aria-selected={active}
          className="mx-tab-main"
          title={active ? labels.renameTab : undefined}
          onClick={() => controller.switchTab(tab.id)}
          onDoubleClick={onRename}
        >
          <LayoutGlyph preset={detectPreset(tab.tree) ?? "columns-2"} />
          {tab.name}
          {tab.dirty ? (
            <span className="mx-dirty" role="img" aria-label={labels.unsavedLayout} />
          ) : null}
        </button>
      )}
      {closable ? (
        <button
          type="button"
          className="mx-tab-x"
          aria-label={labels.closeTab(tab.name)}
          onClick={() => void controller.closeTab(tab.id)}
        >
          <Icon name="close" size={12} />
        </button>
      ) : null}
    </div>
  );
}

function NameInput({
  initial,
  label,
  onDone,
}: {
  initial: string;
  label: string;
  onDone: (name: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Enter and Escape remove the field, which blurs it as well.
  const finished = useRef(false);

  const finish = (name: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(name?.trim() || null);
  };

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <input
      ref={input}
      className="mx-rename"
      defaultValue={initial}
      aria-label={label}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(event.currentTarget.value);
        else if (event.key === "Escape") finish(null);
      }}
    />
  );
}

function LayoutMenu() {
  const { controller, snapshot, slots, labels } = useUi();
  const Menu = slots.components?.Menu ?? PlainMenu;
  const shared = controller.options.sharedLayouts;
  const { layoutId, name } = controller.tab;

  const list = (
    id: string,
    title: string,
    empty: string,
    layouts: typeof snapshot.layouts,
  ): MenuEntry[] => [
    { type: "label", id: `${id}-title`, label: title },
    ...(layouts.length === 0
      ? [{ type: "note" as const, id: `${id}-none`, label: empty }]
      : layouts.map((layout) => ({
          id: `${id}-${layout.id}`,
          label: layout.name,
          hint: labels.paneCount(layout.panes.length),
          onSelect: () => controller.openLayout(layout.id),
        }))),
  ];

  const entries: MenuEntry[] = list("mine", labels.myLayouts, labels.noLayouts, snapshot.layouts);

  if (shared) {
    entries.push(
      { type: "separator", id: "shared-line" },
      ...list("shared", labels.sharedLayouts, labels.noSharedLayouts, shared.layouts),
      { type: "separator", id: "share-line" },
      {
        id: "share",
        label: labels.shareLayout(name),
        onSelect: () => void controller.shareLayout(),
      },
    );

    if (layoutId && shared.layouts.some((layout) => layout.id === layoutId))
      entries.push({
        id: "unshare",
        label: labels.unshareLayout(name),
        danger: true,
        onSelect: () => void controller.unshareLayout(layoutId),
      });
  }

  if (layoutId && snapshot.layouts.some((layout) => layout.id === layoutId))
    entries.push(
      { type: "separator", id: "delete-line" },
      {
        id: "delete",
        label: labels.deleteLayout(name),
        danger: true,
        onSelect: () => controller.deleteLayout(layoutId),
      },
    );

  return (
    <Menu
      trigger={{
        className: "mx-ib",
        "aria-label": labels.layouts,
        title: labels.layouts,
      }}
      entries={entries}
    >
      <Icon name="chevron" />
    </Menu>
  );
}

function Presets() {
  const { controller, snapshot, labels, keymap } = useUi();
  const current = detectPreset(controller.tab.tree);

  const presets: [LayoutPreset, string, string?][] = [
    ["single", labels.presetSingle, keymap.maximise[0]],
    ["columns-2", labels.presetColumns2],
    ["columns-3", labels.presetColumns3],
    ["primary-context", labels.presetPrimary],
    ["rows-2", labels.presetRows2],
  ];

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot sit in a toolbar's flex row
    <span className="mx-presets" role="group" aria-label={labels.presets}>
      {presets.map(([preset, label, binding]) => (
        <button
          key={preset}
          type="button"
          className="mx-preset"
          aria-pressed={
            preset === "single" ? snapshot.maximized : !snapshot.maximized && current === preset
          }
          aria-label={label}
          title={withKey(label, binding)}
          onClick={() => controller.choosePreset(preset)}
        >
          <LayoutGlyph preset={preset} />
        </button>
      ))}
    </span>
  );
}

/** On a narrow screen one pane shows at a time; these switch between them. */
function PaneChips() {
  const { controller, snapshot, labels } = useUi();
  const { tab } = controller;

  if (!snapshot.narrow || tab.panes.length < 2) return null;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot sit in a toolbar's flex row
    <span className="mx-chips" role="group" aria-label={labels.panes}>
      {listPaneIds(tab.tree).map((id, index) => (
        <button
          key={id}
          type="button"
          className="mx-num"
          aria-pressed={id === tab.activeId}
          aria-label={labels.focusPane(index + 1)}
          onClick={() => controller.focus(id)}
        >
          {index + 1}
        </button>
      ))}
    </span>
  );
}
