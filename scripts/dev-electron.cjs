const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const url = process.env.TTS_WORKSHOP_DEV_SERVER_URL || 'http://127.0.0.1:5176/';
const timeoutMs = 30_000;
const startedAt = Date.now();
const electronBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const electronArgs = ['electron', '.'];
const watchDir = path.join(__dirname, '..', 'dist-electron');
let child = null;
let restartTimer = null;
let watcher = null;
let isRestarting = false;
let isShuttingDown = false;

function waitForRenderer() {
  const request = http.get(url, (response) => {
    response.resume();
    if (response.statusCode && response.statusCode < 500) {
      launchElectron();
      return;
    }
    retry();
  });

  request.on('error', retry);
  request.setTimeout(1000, () => {
    request.destroy();
    retry();
  });
}

function retry() {
  if (Date.now() - startedAt > timeoutMs) {
    console.error(`Renderer did not become ready at ${url}`);
    process.exit(1);
  }
  setTimeout(waitForRenderer, 250);
}

function launchElectron() {
  child = spawn(electronBin, electronArgs, {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      TTS_WORKSHOP_DEV_SERVER_URL: url,
    },
  });

  child.on('exit', (code, signal) => {
    child = null;
    if (isShuttingDown || isRestarting || signal === 'SIGTERM' || signal === 'SIGINT') return;
    process.exit(code ?? 0);
  });

  watchElectronBuild();
}

function watchElectronBuild() {
  if (watcher) return;
  if (!fs.existsSync(watchDir)) return;

  watcher = fs.watch(watchDir, { persistent: true }, (_eventType, filename) => {
    if (!filename || !filename.endsWith('.js')) return;
    clearTimeout(restartTimer);
    restartTimer = setTimeout(restartElectron, 250);
  });
}

function restartElectron() {
  if (isShuttingDown || isRestarting) return;
  if (!child) {
    launchElectron();
    return;
  }

  isRestarting = true;
  const oldChild = child;
  oldChild.once('exit', () => {
    isRestarting = false;
    if (isShuttingDown) return;
    launchElectron();
  });
  oldChild.kill();
}

function cleanup() {
  isShuttingDown = true;
  clearTimeout(restartTimer);
  if (watcher) {
    watcher.close();
    watcher = null;
  }
  if (child) {
    child.kill();
    child = null;
  }
}

process.once('SIGINT', () => {
  cleanup();
  process.exit(130);
});

process.once('SIGTERM', () => {
  cleanup();
  process.exit(143);
});

process.once('exit', cleanup);

waitForRenderer();
