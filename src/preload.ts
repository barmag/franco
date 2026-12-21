import { contextBridge, ipcRenderer } from "electron";
import type { View } from "./session";

export interface FrancoApi {
  text(text: string): void;
  edit(arabic: string): void;
  keyboard(show: boolean): void;
  convertNow(): void;
  enter(): void;
  escape(): void;
  size(height: number): void;
  onView(cb: (v: View, enterWaiting: boolean) => void): void;
  onNotice(cb: (message: string) => void): void;
}

const api: FrancoApi = {
  text: (text) => ipcRenderer.send("text", text),
  edit: (arabic) => ipcRenderer.send("edit", arabic),
  keyboard: (show) => ipcRenderer.send("keyboard", show),
  convertNow: () => ipcRenderer.send("convertNow"),
  enter: () => ipcRenderer.send("enter"),
  escape: () => ipcRenderer.send("escape"),
  size: (height) => ipcRenderer.send("size", height),
  onView: (cb) => {
    ipcRenderer.on("view", (_event, v: View, enterWaiting: boolean) => {
      cb(v, enterWaiting);
    });
  },
  onNotice: (cb) => {
    ipcRenderer.on("notice", (_event, message: string) => {
      cb(message);
    });
  },
};

contextBridge.exposeInMainWorld("franco", api);
