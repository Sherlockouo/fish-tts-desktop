/**
 * IPC Handlers — Main process side
 * §11: Batch IPC pattern + audio file management + export
 */
import { ipcMain, BrowserWindow, dialog, app, safeStorage } from 'electron';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from './db';

const AUDIO_FILENAME_PATTERN = /^[0-9a-f-]{36}\.(wav|mp3|pcm|opus)$/i;
const AUDIO_EXT_PATTERN = /^(wav|mp3|pcm|opus)$/i;
const EXPORT_FILENAME_PATTERN = /^[^<>:"/\\|?*\x00-\x1F]+\.wav$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SETTINGS_TABLE_PATTERN = /\bapp_settings\b/i;
const MAX_SOURCE_TEXT_LENGTH = 20_000;
const MAX_STYLE_LENGTH = 1_000;
const MAX_MODEL_LENGTH = 100;
const ENCRYPTED_PREFIX = 'enc:v1:';

interface BatchQuery {
  type: 'select' | 'run';
  sql: string;
  params: unknown[];
}

interface AppSettings {
  deepSeekApiKey?: string;
  deepSeekModel?: string;
  hasDeepSeekKey?: boolean;
}

interface GenerateScriptRequest {
  requestId: string;
  sourceText: string;
  style: string;
  model?: string;
}

interface ScriptRoleResult {
  name: string;
  type: 'character' | 'narrator';
  description: string;
  voiceId?: string;
}

interface ScriptLineResult {
  id?: string;
  role: string;
  text: string;
  emotion?: string;
  voiceId?: string;
}

interface GenerateScriptResult {
  roles: ScriptRoleResult[];
  lines: ScriptLineResult[];
}

interface GenerateScriptPartial {
  requestId: string;
  result: GenerateScriptResult;
}

interface DeepSeekStreamChunk {
  choices?: Array<{
    delta?: {
      content?: string;
    };
  }>;
}

const DEFAULT_DEEPSEEK_MODEL = 'deepseek-v4-pro';

/**
 * Register all IPC handlers
 * §11: All handlers async. Long ops in worker threads.
 */
export function registerIpcHandlers(): void {
  const audioDir = path.join(app.getPath('userData'), 'audio');
  const approvedExportDirs = new Set<string>();
  if (!fs.existsSync(audioDir)) {
    fs.mkdirSync(audioDir, { recursive: true });
  }

  /**
   * §11: Batch IPC — Never N sequential IPC calls. Batch into one round-trip.
   * Wraps all queries in a transaction for consistency.
   */
  ipcMain.handle('db:batch', (_event, queries: BatchQuery[]): unknown[] => {
    validateBatchQueries(queries);
    const db = getDatabase();

    // Execute all queries in a single transaction
    const results = db.transaction(() => {
      return queries.map((query) => {
        if (query.type === 'select') {
          return db.prepare(query.sql).all(...query.params);
        } else {
          const result = db.prepare(query.sql).run(...query.params);
          return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
        }
      });
    })();

    return results;
  });

  /**
   * audio:save — Save audio bytes to userData/audio/<uuid>.<ext>
   * Returns the filename (not full path) for use with app-audio:// protocol
   */
  ipcMain.handle('audio:save', (_event, data: { bytes: number[]; ext: string }): string => {
    const ext = sanitizeAudioExtension(data.ext);
    const filename = `${uuidv4()}.${ext}`;
    const filePath = resolveAudioPath(audioDir, filename);
    const buffer = Buffer.from(data.bytes);
    fs.writeFileSync(filePath, buffer);
    return filename;
  });

  /**
   * audio:export — Copy audio file to user-selected directory
   */
  ipcMain.handle('audio:export', (_event, data: { filename: string; dstDir: string }): void => {
    validateApprovedExportDir(data.dstDir, approvedExportDirs);
    const srcPath = resolveAudioPath(audioDir, data.filename);
    const dstPath = path.join(data.dstDir, data.filename);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
  });

  ipcMain.handle('audio:export-as', (_event, data: { filename: string; dstDir: string; exportName: string }): void => {
    validateApprovedExportDir(data.dstDir, approvedExportDirs);
    const srcPath = resolveAudioPath(audioDir, data.filename);
    const exportName = sanitizeExportFilename(data.exportName);
    const dstPath = path.join(data.dstDir, exportName);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
  });

  /**
   * audio:read — Return saved audio bytes for renderer-side decoding/mixing
   */
  ipcMain.handle('audio:read', (_event, data: { filename: string }): number[] => {
    const srcPath = resolveAudioPath(audioDir, data.filename);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Audio file not found: ${data.filename}`);
    }
    return Array.from(fs.readFileSync(srcPath));
  });

  ipcMain.handle('settings:get', (): AppSettings => {
    const settings = getSettingsFromDb();
    return {
      deepSeekModel: settings.deepSeekModel,
      hasDeepSeekKey: Boolean(settings.deepSeekApiKey?.trim()),
    };
  });

  ipcMain.handle('settings:save', (_event, settings: AppSettings): void => {
    const normalized = normalizeSettingsPayload(settings);
    if (normalized.deepSeekApiKey != null) {
      setSecretSetting('deepSeekApiKey', normalized.deepSeekApiKey);
    }
    setSetting('deepSeekModel', normalized.deepSeekModel || DEFAULT_DEEPSEEK_MODEL);
  });

  ipcMain.handle('deepseek:test', async (_event, settings: AppSettings): Promise<{ ok: boolean }> => {
    const normalized = normalizeSettingsPayload(settings);
    const saved = getSettingsFromDb();
    const apiKey = normalized.deepSeekApiKey || saved.deepSeekApiKey;
    const model = normalized.deepSeekModel || saved.deepSeekModel || DEFAULT_DEEPSEEK_MODEL;
    if (!apiKey) {
      throw new Error('DeepSeek API key is required');
    }

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are a health check endpoint. Reply with ok.' },
          { role: 'user', content: 'ping' },
        ],
        max_tokens: 8,
        stream: false,
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`DeepSeek test failed: ${response.status} ${message}`);
    }

    return { ok: true };
  });

  ipcMain.handle('deepseek:generate-script', async (
    event,
    request: GenerateScriptRequest,
  ): Promise<GenerateScriptResult> => {
    const normalized = normalizeGenerateScriptPayload(request);
    const settings = getSettingsFromDb();
    const apiKey = settings.deepSeekApiKey?.trim();
    if (!apiKey) {
      throw new Error('Configure DeepSeek API key in Settings first');
    }
    if (!normalized.sourceText.trim()) {
      throw new Error('Source text is required');
    }

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: normalized.model || settings.deepSeekModel || DEFAULT_DEEPSEEK_MODEL,
        response_format: { type: 'json_object' },
        stream: true,
        messages: [
          {
            role: 'system',
            content: [
              '你是专业中文配音剧本编辑。必须只输出 JSON。',
              'JSON schema: {"roles":[{"name":"角色名","type":"character|narrator","description":"角色说明"}],"lines":[{"role":"角色名","text":"包含语气标记且可直接配音的台词","emotion":"该句语气标记摘要"}]}',
              '拆分成适合时间线配音的短句；保留旁白；不要输出 markdown。',
              '如果一句话有情绪、音色、气声、笑声、停顿或表演方式，把标记直接放进 text 中受影响片段前，例如："今天天气真好！ [whisper] 你听见什么声音了吗？ [laughing tone] 真是太有趣了！"。',
              'emotion 字段填写该句使用的语气标记摘要，例如 "whisper, laughing tone"；没有特殊语气时可以为空字符串。',
            ].join('\n'),
          },
          {
            role: 'user',
            content: `风格要求：${normalized.style || '自然、适合中文配音'}\n\n原文：\n${normalized.sourceText}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`DeepSeek failed: ${response.status} ${message}`);
    }

    if (!response.body) {
      throw new Error('DeepSeek returned an empty stream');
    }

    const finalResult = await readDeepSeekScriptStream(response.body, (result) => {
      const payload: GenerateScriptPartial = { requestId: normalized.requestId, result };
      event.sender.send('deepseek:script-partial', payload);
    });

    return finalResult;
  });

  /**
   * dialog:pickExportDir — Show native directory picker
   */
  ipcMain.handle('dialog:pickExportDir', async (): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow();
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Export Directory',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    approvedExportDirs.add(result.filePaths[0]);
    return result.filePaths[0];
  });

  /**
   * §9: Sync request handler — no-op for TTS workshop (local only)
   */
  ipcMain.handle('sync:request', () => {
    return { success: true };
  });
}

/**
 * §11: Push deltas to renderer (not request-response)
 */
export function pushDelta(delta: {
  entity: string;
  operation: 'insert' | 'update' | 'delete';
  data: Record<string, unknown>;
  id: string;
  timestamp: number;
}): void {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) {
    win.webContents.send('sync:delta', delta);
  }
}

function sanitizeAudioExtension(ext: string): string {
  if (!AUDIO_EXT_PATTERN.test(ext)) {
    throw new Error(`Unsupported audio extension: ${ext}`);
  }
  return ext.toLowerCase();
}

function resolveAudioPath(audioDir: string, filename: string): string {
  if (!AUDIO_FILENAME_PATTERN.test(filename) || path.basename(filename) !== filename) {
    throw new Error(`Invalid audio filename: ${filename}`);
  }

  const resolvedAudioDir = path.resolve(audioDir);
  const resolvedFilePath = path.resolve(resolvedAudioDir, filename);
  if (!resolvedFilePath.startsWith(`${resolvedAudioDir}${path.sep}`)) {
    throw new Error(`Invalid audio path: ${filename}`);
  }

  return resolvedFilePath;
}

function normalizeScriptResult(value: unknown): GenerateScriptResult {
  if (!isRecord(value)) {
    throw new Error('DeepSeek response is not a JSON object');
  }

  const rawRoles = Array.isArray(value.roles) ? value.roles : [];
  const rawLines = Array.isArray(value.lines) ? value.lines : [];
  const roles: ScriptRoleResult[] = rawRoles
    .filter(isRecord)
    .map((role) => ({
      name: asString(role.name, '旁白'),
      type: role.type === 'character' ? 'character' : 'narrator',
      description: asString(role.description, ''),
      voiceId: asOptionalString(role.voiceId),
    }));

  const lines: ScriptLineResult[] = rawLines
    .filter(isRecord)
    .map((line) => {
      const text = asString(line.text, '');
      return {
        id: asOptionalString(line.id),
        role: asString(line.role, roles[0]?.name ?? '旁白'),
        text,
        emotion: asOptionalString(line.emotion) || extractEmotionMarkers(text),
        voiceId: asOptionalString(line.voiceId),
      };
    })
    .filter((line) => line.text.trim().length > 0);

  if (lines.length === 0) {
    throw new Error('DeepSeek response did not include script lines');
  }

  return {
    roles: roles.length > 0 ? roles : [{ name: '旁白', type: 'narrator', description: 'Narration' }],
    lines,
  };
}

async function readDeepSeekScriptStream(
  body: ReadableStream<Uint8Array>,
  onParsed: (result: GenerateScriptResult) => void,
): Promise<GenerateScriptResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  let content = '';
  let latestParsed: GenerateScriptResult | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      sseBuffer += decoder.decode();
      break;
    }

    sseBuffer += decoder.decode(value, { stream: true });
    const parts = sseBuffer.split(/\r?\n\r?\n/);
    sseBuffer = parts.pop() ?? '';
    for (const part of parts) {
      const parsed = processDeepSeekSseEvent(part, content);
      if (!parsed) continue;
      content = parsed.content;
      if (parsed.result) {
        latestParsed = parsed.result;
        onParsed(parsed.result);
      }
    }
  }

  if (sseBuffer.trim()) {
    const parsed = processDeepSeekSseEvent(sseBuffer, content);
    if (parsed) {
      content = parsed.content;
      if (parsed.result) {
        latestParsed = parsed.result;
        onParsed(parsed.result);
      }
    }
  }

  const finalParsed = latestParsed ?? tryParseScriptContent(content);
  if (!finalParsed) {
    throw new Error('DeepSeek finished without a valid script JSON');
  }
  return finalParsed;
}

function processDeepSeekSseEvent(
  eventText: string,
  currentContent: string,
): { content: string; result: GenerateScriptResult | null } | null {
  let content = currentContent;
  let result: GenerateScriptResult | null = null;
  const lines = eventText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const chunk = JSON.parse(data) as DeepSeekStreamChunk;
      const delta = chunk.choices?.[0]?.delta?.content;
      if (!delta) continue;
      content += delta;
      result = tryParseScriptContent(content);
    } catch {
      // Ignore malformed or incomplete stream events; only valid script JSON is shown.
    }
  }
  return content === currentContent && result == null ? null : { content, result };
}

function tryParseScriptContent(content: string): GenerateScriptResult | null {
  try {
    return normalizeScriptResult(JSON.parse(content));
  } catch {
    return null;
  }
}

function getSettingsFromDb(): Required<Pick<AppSettings, 'deepSeekModel'>> & Pick<AppSettings, 'deepSeekApiKey'> {
  return {
    deepSeekApiKey: getSecretSetting('deepSeekApiKey'),
    deepSeekModel: getSetting('deepSeekModel') || DEFAULT_DEEPSEEK_MODEL,
  };
}

function getSetting(key: string): string | undefined {
  const db = getDatabase();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value?: string } | undefined;
  return row?.value;
}

function setSetting(key: string, value: string): void {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, Date.now());
}

function getSecretSetting(key: string): string | undefined {
  const value = getSetting(key);
  if (!value) return undefined;
  if (!value.startsWith(ENCRYPTED_PREFIX)) {
    setSecretSetting(key, value);
    return value;
  }

  try {
    const encrypted = Buffer.from(value.slice(ENCRYPTED_PREFIX.length), 'base64');
    return safeStorage.decryptString(encrypted);
  } catch {
    return undefined;
  }
}

function setSecretSetting(key: string, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure local storage is not available on this system');
  }
  const encrypted = safeStorage.encryptString(value);
  setSetting(key, `${ENCRYPTED_PREFIX}${encrypted.toString('base64')}`);
}

function validateBatchQueries(queries: BatchQuery[]): void {
  if (!Array.isArray(queries)) {
    throw new Error('Invalid database query batch');
  }
  for (const query of queries) {
    if (!query || (query.type !== 'select' && query.type !== 'run') || typeof query.sql !== 'string' || !Array.isArray(query.params)) {
      throw new Error('Invalid database query');
    }
    if (SETTINGS_TABLE_PATTERN.test(query.sql)) {
      throw new Error('Settings table is not accessible through generic database IPC');
    }
  }
}

function normalizeSettingsPayload(value: unknown): AppSettings {
  if (!isRecord(value)) {
    throw new Error('Invalid settings payload');
  }

  return {
    deepSeekApiKey: typeof value.deepSeekApiKey === 'string' ? value.deepSeekApiKey.trim() : undefined,
    deepSeekModel: normalizeModel(value.deepSeekModel),
  };
}

function normalizeGenerateScriptPayload(value: unknown): GenerateScriptRequest {
  if (!isRecord(value)) {
    throw new Error('Invalid script generation payload');
  }
  const requestId = typeof value.requestId === 'string' && UUID_PATTERN.test(value.requestId) ? value.requestId : '';
  const sourceText = typeof value.sourceText === 'string' ? value.sourceText.trim() : '';
  const style = typeof value.style === 'string' ? value.style.trim() : '';
  if (!requestId) {
    throw new Error('Invalid script generation request id');
  }
  if (!sourceText || sourceText.length > MAX_SOURCE_TEXT_LENGTH) {
    throw new Error(`Source text must be 1-${MAX_SOURCE_TEXT_LENGTH} characters`);
  }
  if (style.length > MAX_STYLE_LENGTH) {
    throw new Error(`Style must be ${MAX_STYLE_LENGTH} characters or fewer`);
  }

  return {
    requestId,
    sourceText,
    style,
    model: normalizeModel(value.model),
  };
}

function normalizeModel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const model = value.trim();
  if (!model) return undefined;
  if (model.length > MAX_MODEL_LENGTH || !/^[\w.-]+$/.test(model)) {
    throw new Error('Invalid DeepSeek model name');
  }
  return model;
}

function sanitizeExportFilename(value: unknown): string {
  const filename = typeof value === 'string' ? value.trim() : '';
  if (!filename || !EXPORT_FILENAME_PATTERN.test(filename) || filename.includes('..')) {
    throw new Error('Invalid export filename');
  }
  return filename;
}

function validateApprovedExportDir(dstDir: string, approvedExportDirs: Set<string>): void {
  if (!approvedExportDirs.has(dstDir)) {
    throw new Error('Export directory must be selected from the native picker first');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function extractEmotionMarkers(text: string): string | undefined {
  const markers = Array.from(text.matchAll(/\[([^\]]+)\]/g))
    .map((match) => match[1]?.trim())
    .filter(Boolean);
  return markers.length > 0 ? Array.from(new Set(markers)).join(', ') : undefined;
}
