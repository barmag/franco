import { execFile } from "node:child_process";

const SHOW_ARGS = [
  "--user",
  "call",
  "org.kde.KWin",
  "/VirtualKeyboard",
  "org.kde.kwin.VirtualKeyboard",
  "forceActivate",
];

const HIDE_ARGS = [
  "--user",
  "set-property",
  "org.kde.KWin",
  "/VirtualKeyboard",
  "org.kde.kwin.VirtualKeyboard",
  "active",
  "b",
  "false",
];

const TIMEOUT_MS = 1000;

export function setKeyboardVisible(visible: boolean, command = "busctl"): Promise<boolean> {
  const args = visible ? SHOW_ARGS : HIDE_ARGS;
  return new Promise<boolean>((resolve) => {
    try {
      execFile(command, args, { timeout: TIMEOUT_MS }, (err) => {
        resolve(!err);
      });
    } catch {
      resolve(false);
    }
  });
}
