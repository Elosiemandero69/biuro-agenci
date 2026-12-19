import { contextBridge, ipcRenderer } from "electron";

const invoke = (ch: string, ...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld("biuro", {
  getState: () => invoke("get-state"),
  getAgents: () => invoke("get-agents"),
  getChat: (agent: string) => invoke("get-chat", agent),
  send: (agent: string, text: string) => invoke("send", agent, text),
  stop: (agent: string) => invoke("stop", agent),
  approve: (id: string, ok: boolean) => invoke("approve", id, ok),
  pendingApprovals: () => invoke("pending-approvals"),
  clearChat: (agent: string) => invoke("clear-chat", agent),
  saveSettings: (s: unknown) => invoke("save-settings", s),
  pickFolder: () => invoke("pick-folder"),
  openFolder: (which: string) => invoke("open-folder", which),
  addOrder: (o: unknown) => invoke("add-order", o),
  updateOrder: (id: string, status: string) => invoke("update-order", id, status),
  getPublications: () => invoke("get-publications"),
  updatePublication: (id: string, status: string) => invoke("update-publication", id, status),
  showReel: (video: string) => invoke("show-reel", video),
  openUrl: (url: string) => invoke("open-url", url),
  onEvent: (cb: (e: unknown) => void) => {
    ipcRenderer.on("ui-event", (_e, data) => cb(data));
  },
});
