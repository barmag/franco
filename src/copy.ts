import { clipboard } from "electron";
import { spawn } from "node:child_process";

function runWlCopy(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const child = spawn("wl-copy", [], { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`wl-copy exited with code ${code}`));
      }
    });
    child.stdin.end(text, "utf8");
  });
}

export async function copyText(text: string): Promise<void> {
  try {
    await clipboard.writeText(text);
    if ((await clipboard.readText()) === text) {
      return;
    }
  } catch {
    // Fall back to wl-copy below.
  }
  await runWlCopy(text);
}
