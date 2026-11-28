/**
 * Keyboard focus trap for a modal panel (WCAG 2.2).
 *
 * Tab and Shift+Tab cycle inside the container. The caller moves focus into
 * the panel on open, returns it to the triggering control on close, and
 * handles Escape.
 */

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isFocusable(el: { tabIndex?: number; disabled?: boolean; hasAttribute?: (name: string) => boolean; checkVisibility?: () => boolean }): boolean {
  if (typeof el.tabIndex === "number" && el.tabIndex < 0) return false;
  if (el.disabled) return false;
  if (typeof el.hasAttribute === "function" && el.hasAttribute("disabled")) return false;
  if (typeof el.checkVisibility === "function" && !el.checkVisibility()) return false;
  return true;
}

/** Focusable controls inside a container, in document order. */
export function focusableControls(root: ParentNode): HTMLElement[] {
  const found = root.querySelectorAll(FOCUSABLE_SELECTOR);
  const list: HTMLElement[] = [];
  for (let i = 0; i < found.length; i++) {
    const el = found[i] as HTMLElement;
    if (isFocusable(el)) list.push(el);
  }
  return list;
}

type TabEvent = { key: string; shiftKey: boolean; preventDefault: () => void };

/**
 * Handle Tab / Shift+Tab so focus cycles inside `root`.
 * Pass `active` in tests; in the browser it defaults to document.activeElement.
 * Returns true when the event was consumed.
 */
export function trapTabKey(root: HTMLElement, event: TabEvent, active?: Element | null): boolean {
  if (event.key !== "Tab") return false;
  const items = focusableControls(root);
  const current =
    active !== undefined ? active : typeof document !== "undefined" ? document.activeElement : null;
  if (items.length === 0) {
    event.preventDefault();
    root.focus();
    return true;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const inside = current != null && typeof root.contains === "function" && root.contains(current as Node);
  if (event.shiftKey) {
    if (!inside || current === first || current === root) {
      event.preventDefault();
      last.focus();
      return true;
    }
  } else if (!inside || current === last || current === root) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

/** Pull focus back if it has left the container. */
export function retainFocus(root: HTMLElement, target: EventTarget | null): void {
  const node = target as Node | null;
  if (node && typeof root.contains === "function" && root.contains(node)) return;
  const items = focusableControls(root);
  (items[0] ?? root).focus();
}
