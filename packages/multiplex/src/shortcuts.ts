export type Platform = "mac" | "other";

export type ShortcutId =
  | "split-right"
  | "split-below"
  | "close"
  | "maximise"
  | "make-primary"
  | "link"
  | "back"
  | "forward"
  | "peek"
  | "pin"
  | "open-beside"
  | "open-below"
  | "tab-new"
  | "tab-next"
  | "save"
  | "focus";

/** Change keys with `['alt+x']`, or turn a shortcut off with `false`. */
export type ShortcutOverrides = Partial<Record<ShortcutId, string[] | false>>;

/*
 * A browser tab keeps Ctrl/Cmd+W, +T and Ctrl+Tab for itself. An installed app
 * gets them, so they are listed second, after keys that work in both.
 */
const DEFAULTS: Record<ShortcutId, string[]> = {
  "split-right": ["mod+\\"],
  "split-below": ["mod+shift+\\"],
  close: ["alt+w", "mod+w"],
  maximise: ["mod+shift+enter"],
  "make-primary": ["mod+shift+p"],
  link: ["mod+l"],
  back: ["mod+["],
  forward: ["mod+]"],
  peek: ["space"],
  pin: ["p"],
  "open-beside": ["alt+enter"],
  "open-below": ["alt+shift+enter"],
  "tab-new": ["alt+t", "mod+t"],
  "tab-next": ["alt+n", "ctrl+tab"],
  save: ["mod+s"],
  focus: ["mod+1"],
};

export type Keymap = Record<ShortcutId, string[]>;

export function keymap(overrides: ShortcutOverrides = {}): Keymap {
  const entries = Object.entries(DEFAULTS).map(([id, keys]) => {
    const own = overrides[id as ShortcutId];

    return [id, own === false ? [] : (own ?? keys)];
  });

  return Object.fromEntries(entries) as Keymap;
}

export function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";

  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent) ? "mac" : "other";
}

interface Binding {
  key: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

export function parseBinding(binding: string, platform: Platform): Binding {
  const parts = binding.toLowerCase().split("+");
  const last = parts.pop() ?? "";
  const mod = parts.includes("mod");

  return {
    key: last === "space" ? " " : last,
    meta: parts.includes("meta") || (mod && platform === "mac"),
    ctrl: parts.includes("ctrl") || (mod && platform !== "mac"),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
  };
}

type KeyPress = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Shift, or Option on a Mac, changes `key` to another character. */
const CODES = new Map([
  ["\\", "Backslash"],
  ["[", "BracketLeft"],
  ["]", "BracketRight"],
]);

function sameKey(event: KeyPress, binding: Binding): boolean {
  if (event.key.toLowerCase() === binding.key) return true;

  if (!binding.alt && !binding.shift) return false;

  return (
    event.code ===
    (CODES.get(binding.key) ??
      (/^[a-z]$/.test(binding.key) ? `Key${binding.key.toUpperCase()}` : undefined))
  );
}

export function bindingMatches(event: KeyPress, binding: string, platform: Platform): boolean {
  const parsed = parseBinding(binding, platform);

  return (
    sameKey(event, parsed) &&
    event.metaKey === parsed.meta &&
    event.ctrlKey === parsed.ctrl &&
    event.altKey === parsed.alt &&
    event.shiftKey === parsed.shift
  );
}

const KEY_LABELS = new Map([
  [" ", "Space"],
  ["enter", "↵"],
  ["tab", "Tab"],
  ["escape", "Esc"],
]);

export function formatShortcut(
  binding: string | undefined,
  platform: Platform = currentPlatform(),
): string {
  if (!binding) return "";
  const parsed = parseBinding(binding, platform);
  const mac = platform === "mac";

  const parts = [
    parsed.meta && "⌘",
    parsed.ctrl && "Ctrl",
    parsed.alt && (mac ? "⌥" : "Alt"),
    parsed.shift && (mac ? "⇧" : "Shift"),
    KEY_LABELS.get(parsed.key) ?? parsed.key.toUpperCase(),
  ].filter(Boolean);

  return parts.join(mac ? "" : "+");
}
