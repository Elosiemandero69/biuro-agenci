import { app } from "electron";
import { autoUpdater } from "electron-updater";

export type UpdateState =
  | { state: "brak" }
  | { state: "sprawdzam" }
  | { state: "aktualna"; version: string }
  | { state: "dostepna"; version: string }
  | { state: "pobieram"; percent: number }
  | { state: "gotowa"; version: string }
  | { state: "blad"; message: string }
  | { state: "niedostepne"; message: string };

let current: UpdateState = { state: "brak" };

/**
 * Aktualizacje pobierane z wydań (Releases) na GitHubie, zgodnie z polem "publish" w package.json.
 * Nic nie pobiera się bez kliknięcia: przy starcie program tylko sprawdza, czy jest nowa wersja.
 */
export function setupUpdater(send: (s: UpdateState) => void) {
  const set = (s: UpdateState) => {
    current = s;
    send(s);
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => set({ state: "sprawdzam" }));
  autoUpdater.on("update-available", (i) => set({ state: "dostepna", version: i.version }));
  autoUpdater.on("update-not-available", () => set({ state: "aktualna", version: app.getVersion() }));
  autoUpdater.on("download-progress", (p) => set({ state: "pobieram", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (i) => set({ state: "gotowa", version: i.version }));
  autoUpdater.on("error", (e) => set({ state: "blad", message: friendly(e) }));

  const check = async () => {
    if (!app.isPackaged) {
      set({ state: "niedostepne", message: "Aktualizacje działają tylko w zainstalowanym programie." });
      return current;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      set({ state: "blad", message: friendly(e) });
    }
    return current;
  };

  // Ciche sprawdzenie chwilę po starcie.
  setTimeout(() => void check(), 5000);

  return {
    state: () => current,
    check,
    async download() {
      await autoUpdater.downloadUpdate();
    },
    install() {
      // isSilent=false: pokaże okno instalatora; isForceRunAfter=true: uruchomi program po aktualizacji.
      autoUpdater.quitAndInstall(false, true);
    },
  };
}

function friendly(e: unknown): string {
  const msg = (e as Error)?.message ?? String(e);
  if (/404|Not Found|Unable to find latest version/i.test(msg)) {
    return "Nie znalazłem wydań programu na GitHubie. Jeśli repozytorium jest prywatne, aktualizacje nie zadziałają.";
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|net::/i.test(msg)) return "Brak połączenia z internetem.";
  return msg.split("\n")[0].slice(0, 300);
}
