import type { WorkspacePane, WorkspaceTab } from "../core/index.js";
import { linkOf, neighbourOf } from "../core/index.js";
import { isBrowserClick } from "../navigation.js";
import { formatShortcut } from "../shortcuts.js";
import type { PaneDescription } from "./context.js";
import { useUi } from "./context.js";
import { Icon } from "./icons.js";
import type { MenuEntry } from "./menu.js";
import { Menu as PlainMenu } from "./menu.js";

export function PaneHeader({
  tab,
  pane,
  number,
  badge,
}: {
  tab: WorkspaceTab;
  pane: WorkspacePane;
  number: number;
  badge: PaneDescription["badge"];
}) {
  const { controller, snapshot, slots, labels, rules } = useUi();
  const kind = rules.kind(pane.href);
  const crumbs = snapshot.crumbs[pane.id] ?? [];
  // The page's title ends its own breadcrumb, and the header shows it anyway.
  const parents = crumbs.filter((crumb, index) => index < crumbs.length - 1 || crumb.href);

  return (
    <div className="mx-ph">
      {tab.panes.length > 1 ? (
        <button
          type="button"
          className="mx-num"
          aria-label={labels.focusPane(number)}
          onClick={() => controller.focus(pane.id)}
        >
          {number}
        </button>
      ) : null}
      <span className="mx-type" title={kind.label}>
        {(kind.icon as React.ReactNode) ?? <Icon name="page" size={16} />}
      </span>
      {parents.length > 0 ? (
        <nav aria-label={labels.breadcrumb} className="mx-path">
          {parents.map((crumb) => (
            <span key={crumb.href ?? crumb.label} className="mx-crumbs">
              {crumb.href ? (
                <a
                  href={crumb.href}
                  className="mx-crumb is-link"
                  onClick={(event) => {
                    if (event.altKey || isBrowserClick(event.nativeEvent)) return;
                    event.preventDefault();
                    controller.navigatePane(pane.id, crumb.href ?? "");
                  }}
                >
                  {crumb.label}
                </a>
              ) : (
                <span className="mx-crumb">{crumb.label}</span>
              )}
              <span className="mx-chev" aria-hidden="true">
                ›
              </span>
            </span>
          ))}
        </nav>
      ) : pane.identifier ? (
        <span className="mx-id">{pane.identifier}</span>
      ) : null}
      <span className="mx-title" title={pane.href}>
        {pane.title}
      </span>
      {badge ? (
        <span className={`mx-mode is-${badge.tone ?? "neutral"}`}>{badge.label}</span>
      ) : null}
      <LinkBadge tab={tab} pane={pane} />
      <span className="mx-sp" />
      <span className="mx-acts">
        {slots.paneActions?.(pane)}
        <PaneButtons tab={tab} pane={pane} />
      </span>
    </div>
  );
}

function LinkBadge({ tab, pane }: { tab: WorkspaceTab; pane: WorkspacePane }) {
  const { controller, slots, labels, keymap } = useUi();
  const Menu = slots.components?.Menu ?? PlainMenu;
  const link = linkOf(tab, pane.id);

  if (!link) return null;
  const leads = link.driverId === pane.id;
  const letter = link.letter.toUpperCase();

  const entries: MenuEntry[] = [
    {
      id: "unlink",
      label: labels.unlink,
      hint: formatShortcut(keymap.link[0]),
      onSelect: () => controller.toggleLink(pane.id),
    },
  ];

  if (!leads)
    entries.unshift({
      id: "lead",
      label: labels.makeDriver,
      onSelect: () => controller.makeDriver(pane.id),
    });

  return (
    <Menu
      trigger={{
        className: "mx-link",
        "data-link": link.letter,
        "aria-label": labels.linkLabel(letter, leads),
      }}
      entries={entries}
    >
      <i aria-hidden="true" />
      <b>{letter}</b>
      <span>{leads ? labels.leads : labels.follows}</span>
    </Menu>
  );
}

function PaneButtons({ tab, pane }: { tab: WorkspaceTab; pane: WorkspacePane }) {
  const { controller, snapshot, slots, labels, keymap } = useUi();
  const Menu = slots.components?.Menu ?? PlainMenu;
  const { workspace } = snapshot;
  const primary = tab.primaryId === pane.id;
  const canPromote = !!slots.describePane && !primary;
  const pinned = workspace.shelf.some((item) => item.href === pane.href);
  const canClose = tab.panes.length > 1 || workspace.tabs.length > 1;
  const linked = !!linkOf(tab, pane.id);

  const maximized = snapshot.maximized && tab.activeId === pane.id && tab.panes.length > 1;

  const extra = slots.paneMenu?.(pane) ?? [];

  const entries: MenuEntry[] = [
    {
      id: "right",
      label: labels.splitRight,
      hint: formatShortcut(keymap["split-right"][0]),
      onSelect: () => controller.split(pane.id, "row"),
    },
    {
      id: "below",
      label: labels.splitBelow,
      hint: formatShortcut(keymap["split-below"][0]),
      onSelect: () => controller.split(pane.id, "column"),
    },
    { type: "separator", id: "line-1" },
    {
      id: "pin",
      label: pinned ? labels.unpin : labels.pin,
      onSelect: () => controller.togglePin(pane.id),
    },
    {
      id: "link",
      label: linked ? labels.unlink : labels.link,
      hint: formatShortcut(keymap.link[0]),
      disabled: !linked && !neighbourOf(tab.tree, pane.id),
      onSelect: () => controller.toggleLink(pane.id),
    },
    { type: "separator", id: "line-2" },
    {
      id: "back",
      label: labels.back,
      hint: formatShortcut(keymap.back[0]),
      disabled: pane.trail.length === 0,
      onSelect: () => controller.step(pane.id, "back"),
    },
    {
      id: "forward",
      label: labels.forward,
      hint: formatShortcut(keymap.forward[0]),
      disabled: pane.forward.length === 0,
      onSelect: () => controller.step(pane.id, "forward"),
    },
    {
      id: "copy",
      label: labels.copyLink,
      onSelect: () => controller.copyLink(pane),
    },
    ...extra,
  ];

  if (canPromote)
    entries.splice(3, 0, {
      id: "primary",
      label: labels.makePrimary,
      hint: formatShortcut(keymap["make-primary"][0]),
      onSelect: () => controller.promote(pane.id),
    });

  return (
    <>
      <button
        type="button"
        className="mx-act is-opt"
        aria-pressed={pinned}
        aria-label={pinned ? labels.unpin : labels.pin}
        title={pinned ? labels.unpin : labels.pin}
        onClick={() => controller.togglePin(pane.id)}
      >
        <Icon name={pinned ? "unpin" : "pin"} />
      </button>
      {canPromote ? (
        <button
          type="button"
          className="mx-act is-opt"
          aria-label={labels.makePrimary}
          title={labels.makePrimary}
          onClick={() => controller.promote(pane.id)}
        >
          <Icon name="main" />
        </button>
      ) : null}
      {tab.panes.length > 1 && !snapshot.narrow ? (
        <button
          type="button"
          className="mx-act"
          aria-pressed={maximized}
          aria-label={maximized ? labels.restore : labels.maximise}
          title={maximized ? labels.restore : labels.maximise}
          onClick={() => controller.toggleMaximise(pane.id)}
        >
          <Icon name={maximized ? "restore" : "maximise"} />
        </button>
      ) : null}
      <Menu
        trigger={{
          className: "mx-act",
          "aria-label": labels.more(pane.title),
        }}
        align="end"
        entries={entries}
      >
        <Icon name="more" />
      </Menu>
      {canClose ? (
        <button
          type="button"
          className="mx-act"
          aria-label={labels.closePaneNamed(pane.title)}
          title={labels.closePane}
          onClick={() => void controller.close(pane.id)}
        >
          <Icon name="close" />
        </button>
      ) : null}
    </>
  );
}
