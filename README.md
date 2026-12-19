# Biuro Agentów

Program na Windows, który pokazuje w jednym oknie pracę trzech agentów AI i zbiera Twoje decyzje.

**Agenci pracują w projekcie Claude „biuro”** (w ramach Twojej subskrypcji), każdy w swoim wątku.
Program nie łączy się z Claude API i nie potrzebuje klucza API, więc nic nie kosztuje.

| Agent | Co robi (w swoim wątku w Claude) |
|---|---|
| 🎮 **Gry** | Aktualizacje i nowe gry w Roblox |
| 📣 **Marketing** | Tytuły, opisy, hashtagi, plan publikacji na TikTok i YouTube Shorts |
| 🎬 **Rolki** | Nagrywanie w OBS i montaż pionowych rolek |

## Jak to działa

```
Projekt Claude (agenci)  ──zapisują stan──▶  folder biura  ◀──czyta na żywo / zapisuje decyzje──  Biuro Agentów.exe
```

- Agenci zapisują swoje zadania, status, dziennik i prośby o zgodę do plików w **folderze biura**.
- Panel odświeża się sam, gdy pliki się zmienią, i pokazuje powiadomienie, gdy agent prosi o decyzję.
- Ty klikasz **Zatwierdź / Odrzuć**, dodajesz **zlecenia** od klientów i **wiadomości dla agentów**. Panel zapisuje to w plikach, które agenci czytają.
- Przycisk **Otwórz wątek w Claude** przenosi Cię do rozmowy z agentem.

Folder biura to domyślnie `pliki` obok zainstalowanego programu (u Adriana: `D:\gówno\applikacje\biuro-agenci\pliki`).
Można go zmienić w **Ustawieniach**. Format plików opisuje [docs/format-stanu.md](docs/format-stanu.md).

## Instalacja i aktualizacje

1. Pobierz `Biuro-Agentow-Setup-….exe` z [najnowszego wydania](https://github.com/Elosiemandero69/biuro-agenci/releases/latest) i uruchom.
   (Windows może ostrzec, że program nie jest podpisany: „Więcej informacji → Uruchom mimo to”.)
2. Kolejne wersje instalujesz z programu: przycisk **🔄 Sprawdź aktualizacje** na dole paska bocznego → **⬇ Aktualizuj** → **Uruchom ponownie i zainstaluj**.
   Program sprawdza też sam przy starcie. Folder `pliki` przy aktualizacji zostaje nietknięty.

Każde scalenie zmian do `main` automatycznie publikuje nowe wydanie (wersja `0.2.<numer>`).

## Dla programisty

```
npm install
npm test        # testy
npm start       # uruchom panel
npm run dist    # instalator .exe (na Windows)
```

Kod: `src/main/office.ts` (odczyt i zapis folderu biura), `src/main/main.ts` (okno, IPC, obserwowanie folderu),
`src/main/types.ts` (format plików), `src/renderer` (wygląd panelu).
