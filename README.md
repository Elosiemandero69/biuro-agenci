# Biuro Agentów

Program na Windows do zarządzania trzema agentami AI (Claude) w jednym oknie:

| Agent | Co robi |
|---|---|
| 🎮 **Gry** | Planuje aktualizacje, pisze i poprawia skrypty Luau w projekcie Roblox (przez Rojo), prowadzi dziennik zmian. |
| 📣 **Marketing** | Tytuły, opisy, hashtagi, pomysły i trendy (szuka w internecie), plan publikacji na TikTok i YouTube Shorts. |
| 🎬 **Rolki** | Steruje nagrywaniem w OBS i montuje pionowe rolki 1080x1920 (cięcie, napisy, muzyka) przez ffmpeg. |

W panelu masz: pulpit ze statusem agentów i zadaniami, czat z każdym agentem, listę **Do zatwierdzenia**,
**Publikacje** (kalendarz), **Zlecenia** od klientów (pod przyszły sklep), **Koszty** API i **Ustawienia**.

## Bezpieczeństwo i kontrola

- Agenci **niczego nie publikują sami**. Marketing przygotowuje publikację, Ty ją zatwierdzasz i wrzucasz (przycisk otwiera folder z rolką i stronę wysyłania).
- Zapis skryptów w grze, tworzenie projektu i start nagrywania wymagają kliknięcia **Zatwierdź**.
- Agenci widzą tylko swój folder roboczy, folder `wspolne` i folder projektu Roblox.
- Klucz API jest zapisany zaszyfrowany na Twoim komputerze (Windows DPAPI).
- Jest miesięczny limit wydatków (domyślnie 20 USD), po którym agenci się zatrzymują.

## Instalacja

1. Pobierz instalator: w repozytorium wejdź w **Actions → Testy i instalator Windows → najnowsze uruchomienie → Artifacts → Biuro-Agentow-instalator**, rozpakuj i uruchom `Biuro Agentów Setup.exe`.
   (Windows może ostrzec, że aplikacja nie jest podpisana: „Więcej informacji → Uruchom mimo to”.)
2. Otwórz **Ustawienia** w programie i wpisz klucz API z [platform.claude.com](https://platform.claude.com) (API Keys).

### Rolki: OBS i ffmpeg

1. W OBS: **Narzędzia → Ustawienia serwera WebSocket → Włącz serwer**. Skopiuj hasło do Ustawień programu (adres zwykle `ws://127.0.0.1:4455`).
2. Zainstaluj ffmpeg, np. w PowerShell: `winget install Gyan.FFmpeg`. Jeśli program go nie znajdzie, wpisz pełną ścieżkę do `ffmpeg.exe` w Ustawieniach.

### Gry: Roblox Studio przez Rojo

1. Zainstaluj [Rojo](https://rojo.space) (np. `winget install Rojo.Rojo` albo przez Aftman) i wtyczkę Rojo do Roblox Studio.
2. W Ustawieniach wskaż folder projektu gry. Jeśli jest pusty, poproś agenta Gry: „utwórz nowy projekt”.
3. W tym folderze uruchom `rojo serve`, a w Studio kliknij **Connect** we wtyczce Rojo. Zmiany agenta pojawią się od razu w Studio.
4. Grę publikujesz sam w Roblox Studio.

## Foldery

Domyślnie `Dokumenty\BiuroAgentow`:

```
BiuroAgentow\
  gry\        marketing\        rolki\        (foldery robocze agentów)
  wspolne\
    rolki\         gotowe rolki (Rolki → Marketing)
    aktualizacje\  opisy aktualizacji (Gry → Marketing)
    publikacje\    publikacje do zatwierdzenia
```

## Dla programisty

```
npm install
npm test        # testy
npm start       # uruchom program
npm run dist    # instalator .exe (na Windows)
```

Kod: `src/main` (proces główny Electron, agenci, narzędzia), `src/renderer` (wygląd panelu), `src/preload.ts` (most między nimi).
Agenci korzystają z Claude API (`@anthropic-ai/sdk`) z własną pętlą narzędzi, dzięki czemu każde ważne działanie może czekać na Twoje zatwierdzenie.
