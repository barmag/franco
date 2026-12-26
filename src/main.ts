import { app, BrowserWindow, ipcMain, Menu, session } from "electron";
import { homedir } from "node:os";
import path, { join } from "node:path";
import { pathToFileURL } from "node:url";
import { convert } from "./convert";
import { copyText } from "./copy";
import { setKeyboardVisible } from "./keyboard";
import { PROMPT_HASH } from "./llm";
import { appendRecord } from "./log";
import { Session, type View } from "./session";
import { trace } from "./trace";

const APP_NAME = "franco";
const WINDOW_WIDTH = 680;
const MAX_WINDOW_HEIGHT = 480;

app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
app.setPath("userData", process.env.FRANCO_PROFILE ?? join(homedir(), ".cache", APP_NAME, "electron"));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win: BrowserWindow | undefined;
  let readyToShow = false;
  let hasSize = false;
  let shown = false;
  let lastHeight = 0;
  let enterActive = false;
  let copying = false;
  let failNextCopy = process.env.FRANCO_TRACE_COPY_FAIL === "1";

  const traceWaiters: Array<(v: View) => void> = [];
  let lastView: View = { state: "empty" };

  const sendView = (v: View, enterWaiting: boolean) => {
    lastView = v;
    trace(
      "view",
      v.state === "error"
        ? { state: v.state, enterWaiting, message: v.message }
        : { state: v.state, enterWaiting },
    );
    if (win && !win.isDestroyed()) {
      win.webContents.send("view", v, enterWaiting);
    }
    if (v.state === "ready" || v.state === "error") {
      const pending = traceWaiters.splice(0);
      for (const cb of pending) {
        cb(v);
      }
    }
  };

  let model = "unknown";
  const onModel = (name: string) => {
    model = name;
  };

  const convSession = new Session(
    (text, signal, example) => convert(text, { signal, example, onModel }),
    sendView,
  );

  const waitForResultView = (wantReady = false): Promise<View> => {
    if (lastView.state === "ready" || (!wantReady && lastView.state === "error")) {
      return Promise.resolve(lastView);
    }
    return new Promise((resolve) => {
      const check = (v: View) => {
        if (v.state === "ready" || (!wantReady && v.state === "error")) {
          resolve(v);
        } else {
          traceWaiters.push(check);
        }
      };
      traceWaiters.push(check);
    });
  };

  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  const sendKey = (
    target: BrowserWindow,
    keyCode: string,
    modifiers?: Electron.InputEvent["modifiers"],
  ) => {
    if (target.isDestroyed()) return;
    target.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    if (keyCode === "Return" && modifiers?.includes("shift")) {
      target.webContents.sendInputEvent({ type: "char", keyCode: "\r", modifiers });
    }
    target.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  };

  const clickAt = (target: BrowserWindow, x: number, y: number, clickCount = 1) => {
    if (target.isDestroyed()) return;
    target.webContents.sendInputEvent({ type: "mouseDown", x, y, button: "left", clickCount });
    target.webContents.sendInputEvent({ type: "mouseUp", x, y, button: "left", clickCount });
  };

  const traceArabic = async (target: BrowserWindow, step: string) => {
    if (target.isDestroyed()) return;
    const info = (await target.webContents.executeJavaScript(
      `(() => {
        const el = document.getElementById("arabic");
        const isField = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
        const selected = isField
          ? el.selectionEnd - el.selectionStart
          : (window.getSelection()?.toString().length ?? 0);
        const chars = ${JSON.stringify(step)} === "selected"
          ? selected
          : (isField ? el.value.length : (el.textContent?.length ?? 0));
        return { chars, readOnly: isField ? el.readOnly : true };
      })()`,
    )) as { chars: number; readOnly: boolean };
    trace("arabic", { step, chars: info.chars, readOnly: info.readOnly });
  };

  const getRect = async (target: BrowserWindow, id: string) =>
    (await target.webContents.executeJavaScript(
      `(() => {
        const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      })()`,
    )) as { x: number; y: number; w: number; h: number };

  const runTraceActions = async (target: BrowserWindow) => {
    const traceEsc = process.env.FRANCO_TRACE_ESC === "1";
    const traceType = process.env.FRANCO_TRACE_TYPE;
    const traceSelect = process.env.FRANCO_TRACE_SELECT === "1";
    const traceEdit = process.env.FRANCO_TRACE_EDIT === "1";
    const traceKeep = process.env.FRANCO_TRACE_KEEP === "1";
    const traceCopyFail = process.env.FRANCO_TRACE_COPY_FAIL === "1";
    if (!traceEsc && traceType === undefined && !traceSelect && !traceEdit) return;

    await sleep(700);
    if (target.isDestroyed()) return;

    if (traceEdit) {
      const emptyRect = await getRect(target, "arabic");
      clickAt(target, Math.round(emptyRect.x + emptyRect.w / 2), Math.round(emptyRect.y + emptyRect.h / 2));
      await sleep(150);
      await traceArabic(target, "empty");

      if (traceType !== undefined) {
        await target.webContents.executeJavaScript(
          `(() => {
            const el = document.getElementById("franco");
            el.value = ${JSON.stringify(traceType)};
            el.dispatchEvent(new Event("input", { bubbles: true }));
          })()`,
        );
      }
      await waitForResultView(true);
      await sleep(150);
      if (target.isDestroyed()) return;
      await traceArabic(target, "ready");

      const readyArabic = await getRect(target, "arabic");
      clickAt(target, Math.round(readyArabic.x + readyArabic.w / 2), Math.round(readyArabic.y + 15));
      await sleep(1500);
      const francoRect = await getRect(target, "franco");
      clickAt(target, Math.round(francoRect.x + francoRect.w / 2), Math.round(francoRect.y + 15));
      await sleep(1500);

      const wordX = Math.round(readyArabic.x + Math.max(10, readyArabic.w - 20));
      const wordY = Math.round(readyArabic.y + 15);
      clickAt(target, wordX, wordY, 1);
      clickAt(target, wordX, wordY, 2);
      await sleep(1500);
      if (target.isDestroyed()) return;
      await traceArabic(target, "selected");

      await target.webContents.insertText("ص");
      sendKey(target, "Return", ["shift"]);
      await sleep(150);
      if (target.isDestroyed()) return;
      await traceArabic(target, "edited");

      if (traceKeep) {
        await target.webContents.executeJavaScript(
          `(() => {
            const el = document.getElementById("franco");
            el.value += " delwa2ty";
            el.dispatchEvent(new Event("input", { bubbles: true }));
          })()`,
        );
        await sleep(100);
        await waitForResultView(true);
        await sleep(150);
        if (target.isDestroyed()) return;
        await traceArabic(target, "kept");
        const hasFix = (await target.webContents.executeJavaScript(
          `document.getElementById("arabic").value.startsWith("ص\\n")`,
        )) as boolean;
        trace("kept", { hasFix });
      }

      sendKey(target, "Return");
      if (traceCopyFail) {
        await sleep(300);
        if (target.isDestroyed()) return;
        const noticeInfo = (await target.webContents.executeJavaScript(
          `(() => {
            const el = document.getElementById("arabic");
            const isField = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
            const footer = document.getElementById("footer")?.textContent ?? "";
            return { footer, chars: isField ? el.value.length : (el.textContent?.length ?? 0) };
          })()`,
        )) as { footer: string; chars: number };
        trace("notice", { message: noticeInfo.footer, footer: noticeInfo.footer, chars: noticeInfo.chars });
        sendKey(target, "Return");
      }
      return;
    }

    if (traceSelect) {
      if (traceType !== undefined) {
        await target.webContents.executeJavaScript(
          `(() => {
            const el = document.getElementById("franco");
            el.value = ${JSON.stringify(traceType)};
            el.dispatchEvent(new Event("input", { bubbles: true }));
          })()`,
        );
      }
      await waitForResultView(true);
      await sleep(100);
      if (target.isDestroyed()) return;
      const rect = (await target.webContents.executeJavaScript(
        `(() => {
          const r = document.getElementById("arabic").getBoundingClientRect();
          return { x: r.left, y: r.top, w: r.width, h: r.height };
        })()`,
      )) as { x: number; y: number; w: number; h: number };
      const y = Math.round(rect.y + rect.h / 2);
      const x1 = Math.round(rect.x + 10);
      const x2 = Math.round(rect.x + Math.max(20, rect.w - 10));
      target.webContents.sendInputEvent({ type: "mouseDown", x: x1, y, button: "left", clickCount: 1 });
      target.webContents.sendInputEvent({ type: "mouseMove", x: x2, y, button: "left", modifiers: ["leftbuttondown"] });
      target.webContents.sendInputEvent({ type: "mouseUp", x: x2, y, button: "left", clickCount: 1 });
      await sleep(200);
      if (target.isDestroyed()) return;
      const nonEmpty = (await target.webContents.executeJavaScript(
        `(() => {
          const el = document.getElementById("arabic");
          return el.selectionEnd > el.selectionStart;
        })()`,
      )) as boolean;
      trace("select", { nonEmpty });
      sendKey(target, "Escape");
      return;
    }

    if (traceType !== undefined) {
      await target.webContents.executeJavaScript(
        `(() => {
          const el = document.getElementById("franco");
          el.value = ${JSON.stringify(traceType)};
          el.dispatchEvent(new Event("input", { bubbles: true }));
        })()`,
      );
      await waitForResultView(false);
      if (target.isDestroyed()) return;
      sendKey(target, "Return");
      if (traceEsc) {
        await sleep(500);
        sendKey(target, "Escape");
        await sleep(500);
        sendKey(target, "Escape");
      }
      return;
    }

    if (traceEsc) {
      await target.webContents.executeJavaScript(`document.getElementById("franco").blur()`);
      await sleep(50);
      sendKey(target, "Escape");
    }
  };

  const maybeShow = () => {
    if (!readyToShow || !hasSize || shown || !win || win.isDestroyed()) return;
    shown = true;
    win.show();
    win.focus();
    trace("shown", { height: lastHeight });

    const target = win;
    const recordFocus = () => {
      if (target.isDestroyed()) return;
      void target.webContents
        .executeJavaScript(`document.hasFocus() && document.activeElement?.id`)
        .then((id) => trace("focus", { id: id || false }))
        .catch(() => {});
    };
    setTimeout(recordFocus, 100);
    void runTraceActions(target);
  };

  app.on("second-instance", () => {
    if (win && !win.isDestroyed()) {
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });

  app.on("before-quit", () => {
    convSession.close();
  });

  const isFromWindow = (sender: Electron.WebContents) =>
    Boolean(win && !win.isDestroyed() && sender === win.webContents);

  ipcMain.on("text", (event, value: unknown) => {
    if (!isFromWindow(event.sender) || copying) return;
    convSession.setText(typeof value === "string" ? value : "");
  });

  ipcMain.on("edit", (event, value: unknown) => {
    if (!isFromWindow(event.sender) || copying || typeof value !== "string") return;
    convSession.edit(value);
  });

  ipcMain.on("keyboard", async (event, show: unknown) => {
    if (!isFromWindow(event.sender) || typeof show !== "boolean") return;
    const ok = await setKeyboardVisible(show);
    trace("keyboard", { action: show ? "show" : "hide", ok });
  });

  ipcMain.on("convertNow", (event) => {
    if (!isFromWindow(event.sender) || copying) return;
    convSession.convertNow();
  });

  ipcMain.on("escape", (event) => {
    if (!isFromWindow(event.sender) || copying) return;
    if (convSession.escape()) {
      convSession.close();
      trace("exit", { reason: "escape" });
      app.quit();
    }
  });

  ipcMain.on("enter", async (event) => {
    if (!isFromWindow(event.sender) || enterActive || copying) return;
    enterActive = true;
    const result = await convSession.take();
    if (result === null) {
      enterActive = false;
      return;
    }
    copying = true;
    try {
      if (failNextCopy) {
        failNextCopy = false;
        throw new Error("simulated copy failure");
      }
      await copyText(result);
    } catch {
      copying = false;
      enterActive = false;
      if (win && !win.isDestroyed()) {
        win.webContents.send("notice", "Couldn't copy");
      }
      return;
    }
    const message = convSession.message();
    if (message) {
      appendRecord({ time: new Date().toISOString(), model, prompt: PROMPT_HASH, ...message });
    }
    trace("copied", {
      chars: result.length,
      lines: result.split("\n").length,
      hasArabic: /[\u0600-\u06FF]/.test(result),
    });
    setTimeout(() => {
      convSession.close();
      trace("exit", { reason: "enter" });
      app.quit();
    }, 100);
  });

  ipcMain.on("size", (event, height: unknown) => {
    if (!isFromWindow(event.sender) || !win || win.isDestroyed()) return;
    if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) return;
    const clamped = Math.max(1, Math.min(MAX_WINDOW_HEIGHT, Math.ceil(height)));
    if (clamped !== lastHeight) {
      lastHeight = clamped;
      win.setContentSize(WINDOW_WIDTH, clamped);
      trace("size", { height: clamped });
    }
    hasSize = true;
    maybeShow();
  });

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setSpellCheckerLanguages([]);
    const popupDir = join(app.getAppPath(), "dist", "popup");
    const allowedPrefix = pathToFileURL(popupDir + path.sep).href;
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !details.url.startsWith(allowedPrefix) });
    });

    win = new BrowserWindow({
      width: WINDOW_WIDTH,
      height: 120,
      useContentSize: true,
      frame: false,
      resizable: false,
      show: false,
      backgroundColor: "#181a1f",
      webPreferences: {
        preload: join(app.getAppPath(), "dist", "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });

    win.once("ready-to-show", () => {
      readyToShow = true;
      maybeShow();
    });

    win.on("closed", () => {
      convSession.close();
      win = undefined;
    });

    void win.loadFile(join(popupDir, "index.html"));
  });
}
