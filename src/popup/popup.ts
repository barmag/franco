import type { FrancoApi } from "../preload";
import type { View } from "../session";

declare global {
  interface Window {
    franco: FrancoApi;
  }
}

const DEBOUNCE_MS = 300;
const KEYBOARD_DELAY_MS = 300;
const DEFAULT_FOOTER = "Enter: copy · Shift+Enter: new line · Esc: close";
const WAITING_FOOTER = "Copies when ready · Esc: stop waiting";

const box = document.getElementById("box") as HTMLDivElement;
const input = document.getElementById("franco") as HTMLTextAreaElement;
const arabic = document.getElementById("arabic") as HTMLTextAreaElement;
const footer = document.getElementById("footer") as HTMLDivElement;

let debounceTimer: number | undefined;
let keyboardTimer: number | undefined;
let keyboardOpened = false;
let francoMouseDown = false;
let hideOnFrancoMouseUp = false;
let lastFocused: HTMLTextAreaElement = input;

const clearKeyboardTimer = () => {
  if (keyboardTimer !== undefined) {
    window.clearTimeout(keyboardTimer);
    keyboardTimer = undefined;
  }
};

const showKeyboardSoon = () => {
  clearKeyboardTimer();
  keyboardTimer = window.setTimeout(() => {
    keyboardTimer = undefined;
    keyboardOpened = true;
    window.franco.keyboard(true);
  }, KEYBOARD_DELAY_MS);
};

const hideKeyboard = () => {
  clearKeyboardTimer();
  if (!keyboardOpened) return;
  keyboardOpened = false;
  window.franco.keyboard(false);
};

const showFooter = (enterWaiting: boolean) => {
  footer.textContent = enterWaiting ? WAITING_FOOTER : DEFAULT_FOOTER;
  footer.classList.remove("error");
  footer.classList.toggle("waiting", enterWaiting);
};

const clearDebounce = () => {
  if (debounceTimer !== undefined) {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
};

const reportSize = () => {
  const height = box.getBoundingClientRect().height;
  window.franco.size(Math.ceil(height));
};

input.addEventListener("input", () => {
  window.franco.text(input.value);
  clearDebounce();
  debounceTimer = window.setTimeout(() => {
    debounceTimer = undefined;
    window.franco.convertNow();
  }, DEBOUNCE_MS);
});

arabic.addEventListener("input", () => {
  window.franco.edit(arabic.value);
  showFooter(false);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    if (e.repeat) return;
    window.franco.escape();
    return;
  }
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (e.isComposing || e.repeat) return;
    clearDebounce();
    window.franco.enter();
  }
});

const keepFocus = () => {
  window.setTimeout(() => {
    if (document.activeElement !== input && document.activeElement !== arabic) {
      lastFocused.focus();
    }
  }, 0);
};

arabic.addEventListener("mousedown", () => {
  clearKeyboardTimer();
});

arabic.addEventListener("click", (e) => {
  if (arabic.readOnly) return;
  if (arabic.selectionEnd > arabic.selectionStart && e.detail === 1) return;
  showKeyboardSoon();
});

input.addEventListener("mousedown", () => {
  francoMouseDown = true;
});

window.addEventListener("mouseup", () => {
  francoMouseDown = false;
  if (hideOnFrancoMouseUp) {
    hideOnFrancoMouseUp = false;
    hideKeyboard();
  }
});

input.addEventListener("focus", () => {
  lastFocused = input;
  clearKeyboardTimer();
  if (keyboardOpened) {
    if (francoMouseDown) {
      hideOnFrancoMouseUp = true;
    } else {
      hideKeyboard();
    }
  }
});

arabic.addEventListener("focus", () => {
  lastFocused = arabic;
});

input.addEventListener("blur", keepFocus);
arabic.addEventListener("blur", keepFocus);

window.franco.onView((v: View, enterWaiting: boolean) => {
  arabic.classList.remove("stale", "error");
  arabic.readOnly = v.state !== "ready";
  let nextValue = "";
  switch (v.state) {
    case "empty":
      nextValue = "";
      break;
    case "pending":
      nextValue = v.arabic ?? "";
      if (v.arabic) {
        arabic.classList.add("stale");
      }
      break;
    case "ready":
      nextValue = v.arabic;
      break;
    case "error":
      nextValue = v.message;
      arabic.classList.add("error");
      break;
  }
  if (arabic.value !== nextValue) {
    arabic.value = nextValue;
  }
  showFooter(enterWaiting);
});

window.franco.onNotice((message: string) => {
  footer.textContent = message;
  footer.classList.remove("waiting");
  footer.classList.add("error");
});

const ro = new ResizeObserver(() => {
  reportSize();
});
ro.observe(box);

reportSize();
input.focus();
