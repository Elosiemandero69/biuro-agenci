import { contextBridge, ipcRenderer } from "electron";

const invoke = (ch: string, ...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld("biuro", {
  snapshot: () => invoke("snapshot"),
  settings: () => invoke("settings"),
  saveSettings: (s: unknown) => invoke("save-settings", s),
  decide: (agent: string, id: string, decision: string, note?: string) => invoke("decide", agent, id, decision, note),
  addOrder: (o: unknown) => invoke("add-order", o),
  updateOrder: (id: string, status: string) => invoke("update-order", id, status),
  addCommand: (agent: string, text: string) => invoke("add-command", agent, text),
  removeCommand: (id: string) => invoke("remove-command", id),
  pickFolder: () => invoke("pick-folder"),
  openPath: (rel: string) => invoke("open-path", rel),
  showFile: (rel: string) => invoke("show-file", rel),
  openUrl: (url: string) => invoke("open-url", url),
  appVersion: () => invoke("app-version"),
  updateState: () => invoke("update-state"),
  updateCheck: () => invoke("update-check"),
  updateDownload: () => invoke("update-download"),
  updateInstall: () => invoke("update-install"),
  onUpdate: (cb: (s: unknown) => void) => {
    ipcRenderer.on("update", (_e, data) => cb(data));
  },
  onSnapshot: (cb: (s: unknown) => void) => {
    ipcRenderer.on("snapshot", (_e, data) => cb(data));
  },
});
