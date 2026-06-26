# Stable Bootstrap Recipe — pnpm + Electron + better-sqlite3

## Root cause

1. `pnpm-workspace.yaml` had `ignoredBuiltDependencies: [better-sqlite3]` → blocked native gyp build → no `better_sqlite3.node`.
2. `electron-builder install-app-deps` needs `prebuild-install` on PATH; missing it = silent skip.
3. Stale dev DB at `~/Library/Application Support/fish-tts-workshop/fish-tts-workshop.db` survived schema change → "Workspace scripts must be an array".

## Minimal stable path

### 1. `pnpm-workspace.yaml`

```yaml
onlyBuiltDependencies:
  - better-sqlite3
  - electron
  - electron-builder
```

(Whitelist > blacklist. pnpm 10 blocks all post-install scripts by default.)

### 2. Add `prebuild-install` as devDep

```bash
pnpm add -D prebuild-install
```

### 3. Install + rebuild against Electron ABI

```bash
pnpm install
pnpm rebuild better-sqlite3            # build node ABI first (sanity)
npx electron-builder install-app-deps  # rebuild native deps for Electron ABI
```

### 4. Wipe stale DB on schema change

```bash
find "$HOME/Library/Application Support/fish-tts-workshop" -name "fish-tts-workshop.db*" -delete
```

### 5. Run

```bash
npm run dev
```

Expected:
- `tsc` watch: `Found 0 errors`
- Vite: `ready` at `http://127.0.0.1:5176/`
- Electron window opens, no SQLite binding error

## Troubleshooting quick map

| Error | Fix |
|---|---|
| `Electron failed to install correctly` | `rm -rf node_modules/electron && pnpm rebuild electron`; check `node_modules/electron/path.txt` exists |
| `Could not locate the bindings file` (better-sqlite3) | `npx electron-builder install-app-deps` (needs `prebuild-install`) |
| `cannot find prebuild-install` | `pnpm add -D prebuild-install` |
| `Workspace database is corrupted` | wipe `~/Library/Application Support/fish-tts-workshop/fish-tts-workshop.db*` |
| pnpm skips postinstall silently | add pkg to `onlyBuiltDependencies` in `pnpm-workspace.yaml` |

## One-shot reset script

```bash
#!/usr/bin/env bash
set -e
rm -rf node_modules dist dist-electron
pnpm install
npx electron-builder install-app-deps
find "$HOME/Library/Application Support/fish-tts-workshop" -name "fish-tts-workshop.db*" -delete 2>/dev/null || true
npm run dev
```
