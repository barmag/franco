import { contextBridge, ipcRenderer } from "electron";
import type { View } from "./session";

export interface FrancoApi {
  text(text: string): void;
  convertNow(): void;
  enter(): void;
  escape(): void;
  size(height: number): void;
  onView(cb: (v: View, enterWaiting: boolean) => void): void;
}

const api: FrancoApi = {
  text: (text) => ipcRenderer.send("text", text),
  convertNow: () => ipcRenderer.send("convertNow"),
  enter: () => ipcRenderer.send("enter"),
  escape: () => ipcRenderer.send("escape"),
  size: (height) => ipcRenderer.send("size", height),
  onView: (cb) => {
    ipcRenderer.on("view", (_event, v: View, enterWaiting: boolean) => {
      cb(v, enterWaiting);
    });
  },
};

contextBridge.exposeInMainWorld("franco", api);
