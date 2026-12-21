import type { FrancoApi } from "../preload";
import type { View } from "../session";

declare global {
  interface Window {
    franco: FrancoApi;
  }
}

const DEBOUNCE_MS = 300;
const DEFAULT_FOOTER = "Enter: copy · Shift+Enter: new line · Esc: close";
const WAITING_FOOTER = "Copies when ready · Esc: stop waiting";

const box = document.getElementById("box") as HTMLDivElement;
const input = document.getElementById("franco") as HTMLTextAreaElement;
const arabic = document.getElementById("arabic") as HTMLDivElement;
const footer = document.getElementById("footer") as HTMLDivElement;

let debounceTimer: number | undefined;
let selectingArabic = false;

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

arabic.addEventListener("mousedown", () => {
  selectingArabic = true;
});

input.addEventListener("focus", () => {
  selectingArabic = false;
});

input.addEventListener("blur", () => {
  window.setTimeout(() => {
    if (!selectingArabic) {
      input.focus();
    }
  }, 0);
});

window.franco.onView((v: View, enterWaiting: boolean) => {
  arabic.classList.remove("stale", "error");
  switch (v.state) {
    case "empty":
      arabic.textContent = "";
      break;
    case "pending":
      arabic.textContent = v.arabic ?? "";
      if (v.arabic) {
        arabic.classList.add("stale");
      }
      break;
    case "ready":
      arabic.textContent = v.arabic;
      break;
    case "error":
      arabic.textContent = v.message;
      arabic.classList.add("error");
      break;
  }
  footer.textContent = enterWaiting ? WAITING_FOOTER : DEFAULT_FOOTER;
  footer.classList.toggle("waiting", enterWaiting);
});

const ro = new ResizeObserver(() => {
  reportSize();
});
ro.observe(box);

reportSize();
input.focus();
