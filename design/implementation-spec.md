# Fish TTS Workshop — implementation contract

Source visual truth: `design/selected-concept.png` (1440 × 1024).

## Product contract

- Local-first Electron desktop client for Fish Speech-compatible TTS APIs.
- Multiple persisted API profiles with URL, token, model, timeout, and connection test.
- Persistent projects, roles, voices, script segments, generation jobs, media, and processing presets.
- Script table, role/voice assignment, batch queue, multitrack timeline, playback, and export.
- Native file dialogs and FFmpeg processing: trim, loudness normalization, denoise, mix, and format conversion.
- GitHub Releases update checks, download progress, and restart-to-install.
- Browser demo bridge mirrors desktop state for deterministic in-app Browser verification.

## Visual contract

- True white `#ffffff` canvas; ink `#151515`; muted `#747474`; hairline `#e9e8e5`.
- Three-column editor: 256px navigation, flexible work surface, 356px inspector.
- 64px command bar, segment table above, multitrack timeline below, 72px transport footer.
- System/PingFang/Inter-style typography, 12–14px UI chrome, restrained 8–12px radii.
- Lucide outline icons at 1.7px optical weight; generated portraits and pastel texture are real assets.
- Open rails, lists, tables, and canvases; no card grid, glow, or decorative gradient.

## Core verification flows

1. App load → persisted workspace hydrates → selected project and segment render.
2. Select/add/edit segment → state and timeline update → reload preserves it.
3. Select API profile → test connection → status changes without leaking the token.
4. Generate selected/all → queued job transitions → result links to segment.
5. Toggle FFmpeg chain → preview command updates → process/export invokes desktop bridge.
6. Transport play/seek/zoom → visible playhead and time display update.
7. Import script/audio → project assets update → export path is selectable.
8. Check for updates → available/progress/ready/error states render.

## Completion gates

- `npm run verify` passes: typecheck, Node tests, production build, artifact verifier.
- Electron main-process services are covered by focused tests for validation and command construction.
- In-app Browser passes page identity, meaningful DOM, overlay, console, screenshot, and interaction checks.
- Native 1440 × 1024 implementation screenshot is compared with the selected concept.
- `design-qa.md` ends with exactly `final result: passed`.
