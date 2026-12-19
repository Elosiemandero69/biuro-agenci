# Format plików biura (instrukcja dla agentów)

Panel **Biuro Agentów** niczego sam nie robi. Agenci (wątki w projekcie Claude „biuro”) pracują w Claude,
a stan swojej pracy zapisują w **folderze biura** na komputerze Adriana. Panel odświeża się sam, gdy plik się zmieni.

Folder biura: `D:\gówno\applikacje\biuro-agenci\pliki`. To domyślny folder zainstalowanego programu: `pliki` obok `Biuro Agentów.exe`.

```
pliki\
  agenci\
    gry.json         ← pisze TYLKO agent Gry
    marketing.json   ← pisze TYLKO agent Marketing
    rolki.json       ← pisze TYLKO agent Rolki
  decyzje.json       ← pisze TYLKO panel (decyzje Adriana)
  zlecenia.json      ← pisze TYLKO panel (zlecenia od klientów)
  polecenia.json     ← pisze TYLKO panel (wiadomości Adriana do agentów)
  wspolne\
    rolki\           ← gotowe rolki (Rolki → Marketing)
    aktualizacje\    ← opisy aktualizacji gier (Gry → Marketing)
```

Każdy plik ma jednego autora. Agent zmienia wyłącznie swój plik w `agenci\` i pliki w `wspolne\`.

## Jak agent zapisuje stan

1. Przeczytaj swój plik `agenci/<id>.json` (przez `device_stage_files`), zmień go i zapisz cały
   (przygotuj go w `/mnt/project-files/biuro/` i wyślij przez `device_commit_files`).
2. Zawsze ustaw `updatedAt` na bieżący czas (ISO 8601, np. `2026-12-19T19:30:00+01:00`).
3. Zapisuj stan przy zmianie: początek pracy, prośba o decyzję, koniec zadania.

## `agenci/<id>.json`

```json
{
  "id": "rolki",
  "name": "Rolki",
  "icon": "🎬",
  "role": "Nagrywanie (OBS) i montaż rolek",
  "status": "pracuje",
  "statusText": "Montuję rolkę z walki z bossem",
  "updatedAt": "2026-12-19T19:30:00+01:00",
  "threadUrl": "https://claude.ai/code/project/chan_01LCAjq96giPYc4XNYtVJdYP?thread=cmsg_...",
  "tasks": [
    { "id": "t1", "title": "Rolka: walka z bossem", "status": "w_toku", "updatedAt": "2026-12-19T19:30:00+01:00" },
    { "id": "t0", "title": "Rolka: nowa mapa", "status": "gotowe", "updatedAt": "2026-12-19T18:00:00+01:00", "result": "wspolne/rolki/mapa.mp4" }
  ],
  "requests": [
    { "id": "r1", "kind": "zgoda", "title": "Czy mogę włączyć nagrywanie w OBS?", "details": "Scena: Gra", "createdAt": "2026-12-19T19:31:00+01:00" }
  ],
  "log": [
    { "at": "2026-12-19T19:30:00+01:00", "text": "Zaczynam montaż rolki z walki z bossem." }
  ]
}
```

- `status`: `bezczynny` | `pracuje` | `czeka` (czekasz na Adriana) | `blad`.
- `tasks[].status`: `nowe` | `w_toku` | `gotowe` | `blad`. Nie usuwaj gotowych zadań, panel pokazuje historię.
- `log`: krótkie wpisy po polsku, najwyżej ok. 100 najnowszych.
- `threadUrl`: link do Twojego wątku, żeby Adrian mógł go otworzyć z panelu.

### Prośba o zgodę

Dopisz element do `requests` z unikalnym `id` (nigdy nie używaj ponownie tego samego id) i ustaw `status: "czeka"`.
Adrian kliknie w panelu **Zatwierdź** albo **Odrzuć**, a panel zapisze decyzję w `decyzje.json`
pod kluczem `"<id agenta>/<id prośby>"`:

```json
{ "rolki/r1": { "decision": "zatwierdzone", "at": "2026-12-19T19:32:00+01:00" } }
```

Możliwe decyzje: `zatwierdzone`, `odrzucone` (wtedy może być `note` z uwagą), `opublikowane` (tylko publikacje).
Prośbę bez decyzji traktuj jako „jeszcze nie”. Nie wykonuj działania bez `zatwierdzone`.

### Publikacja (agent Marketing)

```json
{
  "id": "p7",
  "kind": "publikacja",
  "title": "Pokonałem bossa w 30 sekund! 😱",
  "platform": "tiktok",
  "video": "wspolne/rolki/boss.mp4",
  "description": "Nowa aktualizacja już w grze…",
  "hashtags": ["#roblox", "#obby"],
  "plannedAt": "2026-12-20 18:00",
  "createdAt": "2026-12-19T19:40:00+01:00"
}
```

`platform`: `tiktok` | `youtube`. `video` to ścieżka względem folderu biura.
Niczego nie publikujesz sam: Adrian zatwierdza i wrzuca, a potem oznacza jako `opublikowane`.

## Pliki panelu (tylko do czytania przez agentów)

- `polecenia.json`: `[{ "id", "agent", "text", "createdAt" }]`. Na początku pracy sprawdź polecenia ze swoim `agent`.
  Po wykonaniu dopisz wpis do `log` z id polecenia (panel nie usuwa poleceń sam; Adrian usuwa je przyciskiem).
- `zlecenia.json`: `[{ "id", "client", "description", "agent", "status", "price", "createdAt" }]`.
  `status`: `nowe` | `przyjete` | `w_realizacji` | `zakonczone` | `anulowane`.
