import type { WorkspaceSnapshot } from '../types';

const now = '2026-06-22T10:00:00.000Z';

export function createSeedWorkspace(): WorkspaceSnapshot {
  return {
    schemaVersion: 2,
    projects: [
      { id: 'project-coast', name: '《海边的卡夫卡》广播剧', kind: '广播剧', sampleRate: 48000, bitDepth: 24, createdAt: now, updatedAt: now },
      { id: 'project-brand', name: '夏季品牌短片', kind: '广告', sampleRate: 48000, bitDepth: 24, createdAt: now, updatedAt: now },
    ],
    voices: [
      { id: 'voice-wuran', name: '温和青年 · 吴磊', providerId: 'wuran', language: '中文', description: '低沉、自然，适合旁白与内心独白。', tags: ['温和', '青年', '旁白'] },
      { id: 'voice-xiaoman', name: '清澈少女 · 小满', providerId: 'xiaoman', language: '中文', description: '清澈、克制，适合剧情对白。', tags: ['清澈', '少女', '对白'] },
      { id: 'voice-narrator', name: '纪录片旁白 · 远山', providerId: 'narrator', language: '中文', description: '稳定、厚重，适合知识与纪录片。', tags: ['沉稳', '纪录片'] },
    ],
    roles: [
      { id: 'role-me', projectId: 'project-coast', name: '我（叙述）', voiceId: 'voice-wuran', avatar: '/assets/avatar-male.png', color: '#b8a4f4', description: '第一人称旁白', muted: false, solo: false },
      { id: 'role-sakura', projectId: 'project-coast', name: '佐伯（女）', voiceId: 'voice-xiaoman', avatar: '/assets/avatar-female.png', color: '#f1a9c4', description: '主要女性角色', muted: false, solo: false },
    ],
    scripts: [
      { id: 'script-coast', projectId: 'project-coast', name: '海边的卡夫卡 · 第一章.md', path: '', content: '十五岁那年，我第一次离开家，独自走向陌生的城市。\n火车穿过黑夜，窗外只剩下自己的影子。\n城市的霓虹像一场梦，我在梦里找不到方向。\n直到遇见她——像风一样从我身边经过。\n她说，“世界并不坏，只是我们迷路了。”', createdAt: now, updatedAt: now },
    ],
    segments: [
      { id: 'seg-001', projectId: 'project-coast', index: 1, text: '十五岁那年，我第一次离开家，独自走向陌生的城市。', roleId: 'role-me', trackId: 'role-me', voiceId: 'voice-wuran', startMs: 0, durationMs: 8240, status: 'ready', temperature: 0.8, topP: 0.8, repetitionPenalty: 1.1 },
      { id: 'seg-002', projectId: 'project-coast', index: 2, text: '火车穿过黑夜，窗外只剩下自己的影子。', roleId: 'role-me', trackId: 'role-me', voiceId: 'voice-wuran', startMs: 9000, durationMs: 6310, status: 'ready', temperature: 0.75, topP: 0.8, repetitionPenalty: 1.1 },
      { id: 'seg-003', projectId: 'project-coast', index: 3, text: '城市的霓虹像一场梦，我在梦里找不到方向。', roleId: 'role-me', trackId: 'role-me', voiceId: 'voice-wuran', startMs: 16200, durationMs: 7180, status: 'queued', temperature: 0.85, topP: 0.82, repetitionPenalty: 1.1 },
      { id: 'seg-004', projectId: 'project-coast', index: 4, text: '直到遇见她——像风一样从我身边经过。', roleId: 'role-sakura', trackId: 'role-sakura', voiceId: 'voice-xiaoman', startMs: 24500, durationMs: 5920, status: 'draft', temperature: 0.8, topP: 0.8, repetitionPenalty: 1.1 },
      { id: 'seg-005', projectId: 'project-coast', index: 5, text: '她说，“世界并不坏，只是我们迷路了。”', roleId: 'role-sakura', trackId: 'role-sakura', voiceId: 'voice-xiaoman', startMs: 31400, durationMs: 6470, status: 'draft', temperature: 0.9, topP: 0.85, repetitionPenalty: 1.15 },
    ],
    jobs: [
      { id: 'job-003', projectId: 'project-coast', segmentId: 'seg-003', kind: 'generate', status: 'queued', progress: 0, createdAt: now },
    ],
    media: [
      { id: 'media-music', projectId: 'project-coast', name: '海边的日落（配乐）.wav', path: '', kind: 'music', size: 16_420_000, durationMs: 64000, startMs: 0, visibleOnTimeline: false, gain: 0.22, muted: false, solo: false },
      { id: 'media-music-clip', projectId: 'project-coast', sourceAssetId: 'media-music', name: '海边的日落（配乐）.wav', path: '', kind: 'music', size: 16_420_000, durationMs: 64000, startMs: 0, visibleOnTimeline: true, gain: 0.22, muted: false, solo: false },
      { id: 'media-ambience', projectId: 'project-coast', name: '城市夜晚环境声.wav', path: '', kind: 'effect', size: 8_120_000, durationMs: 42000, startMs: 0, visibleOnTimeline: false, gain: 0.35, muted: false, solo: false },
      { id: 'media-ambience-clip', projectId: 'project-coast', sourceAssetId: 'media-ambience', name: '城市夜晚环境声.wav', path: '', kind: 'effect', size: 8_120_000, durationMs: 42000, startMs: 0, visibleOnTimeline: true, gain: 0.35, muted: false, solo: false },
    ],
    apiProfiles: [
      { id: 'api-local', name: '本地引擎', baseUrl: 'http://127.0.0.1:8080', model: 'fish-speech-1.5', timeoutMs: 120000, healthPath: '/v1/health', voicesPath: '/v1/references/list', ttsPath: '/v1/tts', addVoicePath: '/v1/references/add', deleteVoicePath: '/v1/references/delete', updateVoicePath: '/v1/references/update' },
    ],
    activeProjectId: 'project-coast',
    activeSegmentId: 'seg-001',
    activeProfileId: 'api-local',
    processing: {
      enabled: true,
      preset: '广播级 · 语音增强',
      trim: { enabled: true, startMs: 0 },
      normalize: { enabled: true, targetLufs: -16 },
      denoise: { enabled: true, strength: 12 },
      fade: { enabled: true, inMs: 80, outMs: 120 },
      mix: { enabled: false, backgroundGain: 0.22 },
      format: 'wav', sampleRate: 48000, bitrate: 192,
    },
    generation: { latency: 'balanced', streaming: false, chunkLength: 200 },
    preferences: { language: 'zh-CN', theme: 'light', autoSave: true, exportDirectory: '~/Music/Fish TTS Exports', zoom: 1 },
  };
}
