import assert from "node:assert/strict";
import test from "node:test";
import { focusableControls, retainFocus, trapTabKey } from "./focus-trap.ts";

type FakeEl = {
  id: string;
  tagName: string;
  tabIndex: number;
  disabled: boolean;
  hidden?: boolean;
  focus: () => void;
  hasAttribute: (name: string) => boolean;
  getAttribute: (name: string) => string | null;
};

type FakeRoot = FakeEl & {
  children: FakeEl[];
  querySelectorAll: (selector: string) => FakeEl[];
  contains: (node: FakeEl | null) => boolean;
};

let focused: FakeEl | null = null;

function button(id: string, opts: { disabled?: boolean; hidden?: boolean; tabIndex?: number } = {}): FakeEl {
  const el: FakeEl = {
    id,
    tagName: "BUTTON",
    tabIndex: opts.tabIndex ?? (opts.disabled ? -1 : 0),
    disabled: !!opts.disabled,
    hidden: opts.hidden,
    focus() {
      focused = el;
    },
    hasAttribute(name) {
      return name === "disabled" ? el.disabled : name === "hidden" ? !!el.hidden : false;
    },
    getAttribute() {
      return null;
    },
  };
  return el;
}

function panel(children: FakeEl[]): FakeRoot {
  const root: FakeRoot = {
    id: "panel",
    tagName: "DIV",
    tabIndex: -1,
    disabled: false,
    children,
    focus() {
      focused = root;
    },
    hasAttribute() {
      return false;
    },
    getAttribute() {
      return null;
    },
    querySelectorAll() {
      return children;
    },
    contains(node) {
      return node === root || children.includes(node as FakeEl);
    },
  };
  return root;
}

function event(key: string, shiftKey = false) {
  let prevented = false;
  return {
    key,
    shiftKey,
    preventDefault() {
      prevented = true;
    },
    wasPrevented() {
      return prevented;
    },
  };
}

test("Tab from the last control wraps to the first, and Shift+Tab from the first wraps to the last", () => {
  const sign = button("sign");
  const cancel = button("cancel");
  const root = panel([sign, cancel]);

  focused = cancel;
  const tab = event("Tab");
  assert.equal(trapTabKey(root as unknown as HTMLElement, tab, focused as unknown as Element), true);
  assert.equal(tab.wasPrevented(), true);
  assert.equal(focused, sign);

  focused = sign;
  const shift = event("Tab", true);
  assert.equal(trapTabKey(root as unknown as HTMLElement, shift, focused as unknown as Element), true);
  assert.equal(shift.wasPrevented(), true);
  assert.equal(focused, cancel);
});

test("Tab from the first control, and Shift+Tab from the last, stay with the browser", () => {
  const sign = button("sign");
  const cancel = button("cancel");
  const root = panel([sign, cancel]);

  focused = sign;
  const tab = event("Tab");
  assert.equal(trapTabKey(root as unknown as HTMLElement, tab, focused as unknown as Element), false);
  assert.equal(tab.wasPrevented(), false);
  assert.equal(focused, sign);

  focused = cancel;
  const shift = event("Tab", true);
  assert.equal(trapTabKey(root as unknown as HTMLElement, shift, focused as unknown as Element), false);
  assert.equal(shift.wasPrevented(), false);
  assert.equal(focused, cancel);
});

test("when focus is on the container or outside it, Tab goes to the first control and Shift+Tab to the last", () => {
  const sign = button("sign");
  const cancel = button("cancel");
  const root = panel([sign, cancel]);
  const outside = button("outside");

  focused = root;
  const tab = event("Tab");
  assert.equal(trapTabKey(root as unknown as HTMLElement, tab, focused as unknown as Element), true);
  assert.equal(focused, sign);

  focused = outside;
  const shift = event("Tab", true);
  assert.equal(trapTabKey(root as unknown as HTMLElement, shift, focused as unknown as Element), true);
  assert.equal(focused, cancel);
});

test("a panel with no focusable control keeps focus on the container", () => {
  const root = panel([button("gone", { disabled: true })]);
  // Disabled controls are not focusable.
  root.querySelectorAll = () => [];
  focused = root;
  const tab = event("Tab");
  assert.equal(trapTabKey(root as unknown as HTMLElement, tab, focused as unknown as Element), true);
  assert.equal(tab.wasPrevented(), true);
  assert.equal(focused, root);
});

test("keys other than Tab are left alone", () => {
  const sign = button("sign");
  const root = panel([sign]);
  focused = sign;
  const escape = event("Escape");
  assert.equal(trapTabKey(root as unknown as HTMLElement, escape, focused as unknown as Element), false);
  assert.equal(escape.wasPrevented(), false);
  assert.equal(focused, sign);
});

test("focusableControls skips disabled controls and negative tabindex", () => {
  const sign = button("sign");
  const gone = button("gone", { disabled: true });
  const inert = button("inert", { tabIndex: -1 });
  const cancel = button("cancel");
  const root = panel([sign, gone, inert, cancel]);
  const items = focusableControls(root as unknown as ParentNode);
  assert.deepEqual(
    items.map((el) => (el as unknown as FakeEl).id),
    ["sign", "cancel"],
  );
});

test("retainFocus pulls focus back when it leaves the panel, and leaves it when it stays", () => {
  const sign = button("sign");
  const cancel = button("cancel");
  const root = panel([sign, cancel]);
  const outside = button("outside");

  focused = outside;
  retainFocus(root as unknown as HTMLElement, outside as unknown as EventTarget);
  assert.equal(focused, sign);

  focused = cancel;
  retainFocus(root as unknown as HTMLElement, cancel as unknown as EventTarget);
  assert.equal(focused, cancel);
});
