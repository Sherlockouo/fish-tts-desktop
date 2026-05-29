# TTS Workshop — Electron

Local-first desktop app for the Fish Speech TTS service, built on Electron 30 + React 18 + MobX + better-sqlite3.

## Launch

```bash
cd templates/electron-template
npm install                  # one time (includes electron-rebuild for better-sqlite3)
npm run dev                  # Vite dev server + Electron window with DevTools
```

`npm run build:electron` produces a packaged app in `release/`.

If `better-sqlite3` fails to load (NODE_MODULE_VERSION mismatch), re-run `npm run postinstall` or `npx electron-rebuild`.

## Layout

```
┌─────────────┬─────────────────────────┬──────────────┐
│ VoicePanel  │ Playground              │ HistoryPanel │
│ (voices)    │ (Single / Batch + params│ (history +   │
│             │   in tab bar)           │  inline play)│
└─────────────┴─────────────────────────┴──────────────┘
```

## Features

| Feature             | File                                                |
| ------------------- | --------------------------------------------------- |
| Voice CRUD          | `src/views/VoicePanel.tsx`                          |
| Single TTS          | `src/views/Playground.tsx` → `SingleMode`           |
| Batch TTS           | `src/views/Playground.tsx` → `BatchMode`            |
| History (+ reuse)   | `src/views/HistoryPanel.tsx`                        |
| Command palette     | `src/views/CommandPalette.tsx` (Cmd/Ctrl+K)         |
| Server API client   | `src/lib/api.ts`                                    |
| Main IPC handlers   | `electron/ipc.ts` (DB batch, audio save/export)     |
| Audio file protocol | `electron/main.ts` → `app-audio://<filename>`       |

## Configuration

- **TTS server URL** — `src/lib/api.ts` → `TTS_BASE_URL` (currently `http://192.168.1.246:8080`)
- **Audio storage** — Electron `app.getPath('userData') + /audio/<uuid>.<ext>` (see `electron/main.ts::registerAudioProtocol`)
- **SQLite path** — same userData dir, file `tts-workshop.db` (see `electron/db.ts`)

The renderer plays audio via the custom `app-audio://` protocol so paths in the DB stay short.

## Keyboard

- `⌘K` / `Ctrl+K` — command palette
- `g` — generate TTS for current text in Single mode
- `1` / `2` — switch Single / Batch tab
- `t` — toggle dark / light theme
- `Esc` — close palette

## Architecture notes

- `§1` Bootstrap: shell paint → `dbClient.batch` (voices + history in one IPC) → hydrate stores → render → start sync + fetch fresh voice list
- `§2` Optimistic mutations: `historyStore.addEntry` writes to MobX + DB before TTS request returns; updates entry status afterwards
- `§3` Reactive state: MobX `observable.array` + `makeAutoObservable` for granular per-property reactivity
- `§4` Code splitting: `VoicePanel`, `Playground`, `HistoryPanel`, `CommandPalette` all lazy
- `§9` SyncEngine: simplified — listens for main-pushed deltas (none today; placeholder for future server sync)
- `§11` IPC: contextIsolation: true + sandbox: false; all DB calls batched through `db:batch`; audio saved via `audio:save` (Buffer write)
