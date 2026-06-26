# Fish TTS Workshop

Local-first desktop production client for Fish Speech-compatible TTS APIs. It combines script segmentation, role/voice assignment, batch generation, a multitrack timeline, native FFmpeg processing, persistent projects, and GitHub Releases updates.

## Run

```bash
npm install
npm run dev
```

For the deterministic browser verification surface (Vite will print the actual port if 5176 is occupied):

```bash
npm run dev:renderer
# http://127.0.0.1:5176/
```

Browser mode stores workspace metadata in localStorage but calls the configured Fish Speech API directly. Electron mode uses SQLite, native dialogs, disk caching, real Fish TTS requests, bundled FFmpeg, and the updater.

## Verify

```bash
npm run verify
```

This runs both TypeScript projects, focused Node tests, the production build, and artifact/contract checks. Visual and interaction QA is recorded in `design-qa.md` after the in-app Browser pass.

## Fish API profiles

Open **设置 → API 与模型**. Each profile persists:

- Base URL and optional bearer token
- model name
- health, voice-list, TTS, reference-add, reference-update, and reference-delete endpoint paths
- request timeout

Tokens are encrypted with Electron `safeStorage` when the OS keychain is available. Connection tests and TTS requests run in the main process rather than the renderer.

Default compatibility contract:

- `GET /v1/health`
- `GET /v1/references/list`
- `POST /v1/tts`
- `POST /v1/references/add`
- `POST /v1/references/update`
- `DELETE /v1/references/delete`

Requests send `Accept: application/json`; this matters because Fish Speech otherwise defaults `/v1/references/list` to MessagePack. TTS generation follows the server's `ServeTTSRequest` fields (`temperature`, `top_p`, `repetition_penalty`, `chunk_length`, and related options) rather than UI-only pseudo parameters.

All endpoint paths are editable per profile. Voice records support local display-name/description editing plus service-side sync, upload, rename, and delete.

## Pages and URLs

The renderer uses durable hash URLs so every workspace surface is directly addressable in Electron and in a browser build:

- `#/studio`, `#/scripts`, `#/roles`, `#/voices`
- `#/media`, `#/effects`, `#/queue`
- `#/settings/api`, `#/settings/generation`, `#/settings/storage`, `#/settings/updates`

## Desktop capabilities

- SQLite workspace persistence under Electron `userData`
- fixed `workspace/{scripts,media,effects,voices,cache,exports}` directories
- imported scripts/audio copied into their matching managed directory
- reference-voice sync, upload, rename, and server deletion
- deterministic TTS disk cache keyed by API/model/voice/text/generation parameters
- editable multitrack timeline: seek, move, trim, cross-role assignment, media positioning, mute/solo, zoom, undo/redo
- bundled FFmpeg: trim, denoise, EBU R128 loudness normalization, fades, background mixing, resampling, and WAV/MP3/FLAC/Opus conversion
- GitHub update checks, download progress, and restart-to-install

## Release and update

Push a `v*` tag or run the **Release desktop app** workflow. GitHub Actions verifies and publishes macOS, Windows, and Linux artifacts through `electron-builder`. Auto-update metadata is published with the release.

For signed production releases configure repository secrets:

- `CSC_LINK`
- `CSC_KEY_PASSWORD`

The repository/provider settings live in `electron-builder.yml`; update `owner` and `repo` if the GitHub remote changes.

## Architecture

```text
React renderer
  └─ typed bridge contract
      ├─ browser demo bridge → localStorage + deterministic media
      └─ Electron preload → IPC
           ├─ SQLite + OS-encrypted secrets
           ├─ Fish API client
           ├─ FFmpeg worker
           ├─ native files/dialogs
           └─ electron-updater
```

The accepted visual source is `design/selected-concept.png`; the durable product and verification contract is `design/implementation-spec.md`.
