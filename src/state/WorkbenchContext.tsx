import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bridge } from '../lib/bridge';
import { createSeedWorkspace } from '../data/seed';
import type { ApiProfile, Segment, SettingsSection, UpdateState, ViewId, Voice } from '../types';
import { useTimelinePlayback } from '../features/playback/useTimelinePlayback';
import { useWorkspace } from './useWorkspace';
import { mergeServerVoices, remapDeletedVoice } from '../features/voices/voice-state';
import { DEFAULT_MEDIA_DURATION_MS, isTimelineMediaClip, segmentGenerationKey } from '../features/library-utils';
import { appendProjectSegmentsFromLines, deleteTimelineSelections, insertDraftSegment, setSegmentDurationAndPushFollowers } from '../features/timeline/operations';
import { segmentTrackId } from '../features/timeline/engine';

type ApiState = { state: 'idle' | 'testing' | 'ok' | 'error'; message?: string };

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function readRoute(): { view: ViewId; settingsSection: SettingsSection } {
  const route = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const candidate = route[0] === 'script' ? 'studio' : route[0];
  const view: ViewId = ['studio', 'scripts', 'roles', 'voices', 'media', 'effects', 'queue', 'settings'].includes(candidate)
    ? candidate as ViewId : 'studio';
  const settingsSection: SettingsSection = ['api', 'generation', 'storage', 'updates'].includes(route[1])
    ? route[1] as SettingsSection : 'api';
  return { view, settingsSection };
}

export function formatTime(ms: number, precise = false): string {
  const value = Math.max(0, ms);
  const minutes = Math.floor(value / 60000);
  const seconds = Math.floor((value % 60000) / 1000);
  const millis = Math.floor(value % 1000);
  return precise
    ? `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function splitScript(text: string): string[] {
  return text
    .split(/\r?\n+/)
    .flatMap((line) => {
      const cleaned = line.replace(/^[-*#\d.\s]+/, '').trim();
      return cleaned ? [cleaned] : [];
    });
}

async function readAudioDurationMs(url?: string): Promise<number | undefined> {
  if (!url) return undefined;
  return new Promise((resolve) => {
    const audio = new Audio(url);
    const timer = window.setTimeout(() => resolve(undefined), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => { window.clearTimeout(timer); resolve(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : undefined); };
    audio.onerror = () => { window.clearTimeout(timer); resolve(undefined); };
  });
}

function cleanError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^TypeError:\s*/i, '');
}

export function previewFfmpeg(snapshot: ReturnType<typeof useWorkspace>['snapshot'], segment?: Segment): string {
  const chain = snapshot.processing;
  const filters: string[] = [];
  if (chain.denoise.enabled) filters.push(`afftdn=nr=${chain.denoise.strength}`);
  if (chain.normalize.enabled) filters.push(`loudnorm=I=${chain.normalize.targetLufs}:TP=-1.5:LRA=11`);
  if (chain.fade.enabled) filters.push(`afade=t=in:d=${(chain.fade.inMs / 1000).toFixed(2)}`);
  const mix = chain.mix.enabled ? ` -i background.wav -filter_complex "[0:a]${filters.join(',')}[voice];[1:a]volume=${chain.mix.backgroundGain}[bg];[voice][bg]amix=inputs=2:duration=first"` : filters.length ? ` -af "${filters.join(',')}"` : '';
  return `ffmpeg -i ${segment?.audioPath ? 'input.wav' : '<生成音频>'}${mix} -ar ${chain.sampleRate} output.${chain.format}`;
}

function useWorkbenchValue() {
  const workspace = useWorkspace();
  const initialRoute = readRoute();
  const [view, setViewState] = useState<ViewId>(initialRoute.view);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(initialRoute.settingsSection);
  const [search, setSearch] = useState('');
  const [inspectorTab, setInspectorTab] = useState<'segment' | 'voice' | 'advanced'>('segment');
  const [toast, setToast] = useState<string | null>(null);
  const [apiState, setApiState] = useState<ApiState>({ state: 'idle' });
  const [updateState, setUpdateState] = useState<UpdateState>({ state: 'idle' });
  const [ffmpegProgress, setFfmpegProgress] = useState(0);
  const exportJobRef = useRef('');
  const [voicePreview, setVoicePreview] = useState<{ voiceId: string; url?: string; loading: boolean }>({ voiceId: '', loading: false });

  const setView = useCallback((next: ViewId, section: SettingsSection = 'api') => {
    const hash = next === 'settings' ? `#/settings/${section}` : `#/${next}`;
    if (window.location.hash !== hash) window.location.hash = hash;
    setViewState(next);
    if (next === 'settings') setSettingsSection(section);
  }, []);

  useEffect(() => {
    if (!window.location.hash) window.history.replaceState(null, '', '#/studio');
    const onHashChange = () => {
      const route = readRoute();
      setViewState(route.view);
      setSettingsSection(route.settingsSection);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => bridge.onUpdateState(setUpdateState), []);
  useEffect(() => bridge.onFfmpegProgress(setFfmpegProgress), []);
  useEffect(() => {
    if (!exportJobRef.current) return;
    const current = workspace.snapshot.jobs.find((item) => item.id === exportJobRef.current);
    if (!current || current.status !== 'running' || current.progress >= ffmpegProgress) return;
    workspace.update((draft) => {
      const job = draft.jobs.find((item) => item.id === exportJobRef.current);
      if (job?.status === 'running') job.progress = ffmpegProgress;
    });
  }, [ffmpegProgress, workspace]);

  const timelineDuration = useMemo(() => Math.max(
    60000,
    ...workspace.projectSegments.map((segment) => segment.startMs + segment.durationMs),
    ...workspace.snapshot.media
      .filter((asset) => asset.projectId === workspace.snapshot.activeProjectId)
      .filter(isTimelineMediaClip)
      .map((asset) => asset.startMs + (asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS)),
  ), [workspace.projectSegments, workspace.snapshot.activeProjectId, workspace.snapshot.media]);
  const projectMedia = useMemo(() => workspace.snapshot.media.filter((asset) => asset.projectId === workspace.snapshot.activeProjectId && isTimelineMediaClip(asset)), [workspace.snapshot.activeProjectId, workspace.snapshot.media]);
  const { playing, setPlaying, looping, setLooping, volume, setVolume, playheadMs, setPlayheadMs, togglePlayback } = useTimelinePlayback({
    segments: workspace.projectSegments, roles: workspace.projectRoles, media: projectMedia, durationMs: timelineDuration,
  });

  const selectProject = useCallback((projectId: string) => {
    workspace.update((draft) => {
      draft.activeProjectId = projectId;
      draft.activeSegmentId = draft.segments.find((segment) => segment.projectId === projectId)?.id ?? '';
    });
    setView('studio');
  }, [workspace]);

  const addProject = useCallback(() => {
    const projectId = id('project');
    const roleId = id('role');
    const segmentId = id('segment');
    workspace.update((draft) => {
      const createdAt = new Date().toISOString();
      draft.projects.push({ id: projectId, name: '未命名配音项目', kind: '项目', sampleRate: 48000, bitDepth: 24, createdAt, updatedAt: createdAt });
      draft.roles.push({ id: roleId, projectId, name: '旁白', voiceId: draft.voices[0]?.id ?? '', avatar: '/assets/avatar-male.png', color: '#b8a4f4', description: '', muted: false, solo: false });
      draft.segments.push({ id: segmentId, projectId, index: 1, text: '在这里输入第一段脚本。', roleId, trackId: roleId, voiceId: draft.voices[0]?.id ?? '', startMs: 0, durationMs: 4000, status: 'draft', temperature: 0.8, topP: 0.8, repetitionPenalty: 1.1 });
      draft.activeProjectId = projectId;
      draft.activeSegmentId = segmentId;
    });
    notify('新项目已创建');
  }, [notify, workspace]);

  const renameProject = useCallback((name: string) => {
    const value = name.trim(); if (!value) return;
    workspace.update((draft) => { const project = draft.projects.find((item) => item.id === draft.activeProjectId); if (project) { project.name = value; project.updatedAt = new Date().toISOString(); } });
    notify('项目已重命名');
  }, [notify, workspace]);

  const deleteProject = useCallback(async (projectId: string) => {
    if (workspace.snapshot.projects.length <= 1) { notify('至少保留一个项目'); return; }
    const files = [
      ...workspace.snapshot.scripts.filter((item) => item.projectId === projectId && item.path).map((item) => item.path),
      ...workspace.snapshot.media.filter((item) => item.projectId === projectId && item.path && item.kind !== 'output' && !item.sourceAssetId).map((item) => item.path),
    ];
    try {
      await Promise.all(files.map((filePath) => bridge.deleteWorkspaceFile(filePath)));
    } catch (error) {
      notify(cleanError(error, '项目文件删除失败，已保留项目数据'));
      return;
    }
    workspace.update((draft) => {
      const next = draft.projects.find((project) => project.id !== projectId)!;
      const segmentIds = new Set(draft.segments.filter((segment) => segment.projectId === projectId).map((segment) => segment.id));
      draft.projects = draft.projects.filter((project) => project.id !== projectId);
      draft.roles = draft.roles.filter((role) => role.projectId !== projectId);
      draft.scripts = draft.scripts.filter((script) => script.projectId !== projectId);
      draft.segments = draft.segments.filter((segment) => segment.projectId !== projectId);
      draft.jobs = draft.jobs.filter((job) => job.projectId !== projectId && !segmentIds.has(job.segmentId));
      draft.media = draft.media.filter((asset) => asset.projectId !== projectId);
      draft.activeProjectId = next.id; draft.activeSegmentId = draft.segments.find((segment) => segment.projectId === next.id)?.id ?? '';
    });
    setView('studio'); notify('项目已删除');
  }, [notify, setView, workspace]);

  const addSegment = useCallback(() => {
    workspace.update((draft) => {
      insertDraftSegment(draft, { makeId: () => id('segment'), durationMs: 4200, placement: 'append' });
    });
  }, [workspace]);

  const deleteSegment = useCallback((segmentId: string) => {
    let deleted = false;
    workspace.update((draft) => {
      deleted = Boolean(deleteTimelineSelections(draft, [{ kind: 'segment', id: segmentId }]));
    });
    notify(deleted ? '片段已删除' : '片段或轨道已锁定');
  }, [notify, workspace]);

  const generate = useCallback(async (segmentIds: string[]) => {
    const profile = workspace.activeProfile;
    if (!profile) return;
    const jobIds = new Map<string, string>();
    workspace.update((draft) => {
      for (const segmentId of segmentIds) {
        const segment = draft.segments.find((item) => item.id === segmentId);
        if (!segment) continue;
        segment.status = 'queued';
        const jobId = id('job');
        jobIds.set(segmentId, jobId);
        draft.jobs.push({ id: jobId, projectId: segment.projectId, segmentId, kind: 'generate', status: 'queued', progress: 0, createdAt: new Date().toISOString() });
      }
    });

    let lockedOverlapCount = 0;
    for (const segmentId of segmentIds) {
      const segment = workspace.snapshot.segments.find((item) => item.id === segmentId);
      if (!segment) continue;
      const providerId = workspace.snapshot.voices.find((voice) => voice.id === segment.voiceId)?.providerId;
      const jobId = jobIds.get(segmentId);
      if (!providerId) {
        workspace.update((draft) => {
          const target = draft.segments.find((item) => item.id === segmentId);
          const job = draft.jobs.find((item) => item.id === jobId);
          if (target) { target.status = 'error'; target.error = '片段未绑定有效的服务端音色'; }
          if (job) { job.status = 'error'; job.error = '片段未绑定有效的服务端音色'; }
        });
        continue;
      }
      workspace.update((draft) => {
        const target = draft.segments.find((item) => item.id === segmentId);
        const job = draft.jobs.find((item) => item.id === jobId);
        if (target) target.status = 'generating';
        if (job) { job.status = 'running'; job.progress = 0.35; }
      });
      try {
        const result = await bridge.generateSpeech(profile, {
          text: segment.text, reference_id: providerId, format: 'wav',
          normalize: true, streaming: workspace.snapshot.generation.streaming,
          latency: workspace.snapshot.generation.latency,
          chunk_length: workspace.snapshot.generation.chunkLength,
          seed: workspace.snapshot.generation.seed,
          temperature: segment.temperature, top_p: segment.topP, repetition_penalty: segment.repetitionPenalty,
        });
        const generatedDurationMs = result.durationMs ?? await readAudioDurationMs(result.url);
        let lockedOverlap = false;
        workspace.update((draft) => {
          const target = draft.segments.find((item) => item.id === segmentId);
          const job = draft.jobs.find((item) => item.id === jobId);
          if (target) {
            target.status = 'ready';
            target.audioUrl = result.url;
            target.audioPath = result.path;
            if (generatedDurationMs) lockedOverlap = !setSegmentDurationAndPushFollowers(draft, target.id, generatedDurationMs);
            target.generationKey = segmentGenerationKey(profile, workspace.snapshot.generation, segment, providerId);
            target.error = undefined;
          }
          if (job) { job.status = 'done'; job.progress = 1; }
        });
        if (lockedOverlap) lockedOverlapCount += 1;
      } catch (error) {
        const message = cleanError(error, '生成失败');
        workspace.update((draft) => {
          const target = draft.segments.find((item) => item.id === segmentId);
          const job = draft.jobs.find((item) => item.id === jobId);
          if (target) { target.status = 'error'; target.error = message; }
          if (job) { job.status = 'error'; job.error = message; }
        });
      }
    }
    notify(lockedOverlapCount ? `${segmentIds.length} 个片段处理完成，${lockedOverlapCount} 处因锁定片段保留重叠` : `${segmentIds.length} 个片段处理完成`);
  }, [notify, workspace]);

  const importScript = useCallback(async () => {
    const files = await bridge.importFiles('script');
    const lines = splitScript(files[0]?.text ?? '');
    if (!lines.length) return;
    workspace.update((draft) => {
      appendProjectSegmentsFromLines(draft, draft.activeProjectId, lines, () => id('segment'));
      const file = files[0];
      if (file) draft.scripts.push({ id: id('script'), projectId: draft.activeProjectId, name: file.name, path: file.path, content: file.text ?? '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    });
    notify(`已导入 ${lines.length} 个片段`);
  }, [notify, workspace]);

  const importMedia = useCallback(async (kind: 'music' | 'effect' | 'reference' = 'music') => {
    const files = await bridge.importFiles(kind === 'effect' ? 'effect' : 'audio');
    const withDuration = await Promise.all(files.map(async (file) => ({ ...file, durationMs: await readAudioDurationMs(file.url) })));
    workspace.update((draft) => {
      for (const file of withDuration) draft.media.push({ id: id('media'), projectId: draft.activeProjectId, name: file.name, path: file.path, audioUrl: file.url, kind, size: file.size, durationMs: file.durationMs, startMs: 0, visibleOnTimeline: false, gain: kind === 'music' ? 0.22 : 0.7, muted: false, solo: false });
    });
    notify(`已导入 ${files.length} 个音频文件`);
  }, [notify, workspace]);
  const importAudio = useCallback(() => importMedia('music'), [importMedia]);

  const testApi = useCallback(async (profile: ApiProfile = workspace.activeProfile) => {
    if (!profile) return;
    setApiState({ state: 'testing' });
    try {
      const result = await bridge.testConnection(profile);
      const voices = await bridge.listVoices(profile);
      if (!voices.length) throw new Error('连接成功，但服务端没有可用音色');
      await bridge.generateSpeech(profile, { text: '测试。', reference_id: voices[0], format: 'wav', normalize: true, streaming: false, use_memory_cache: 'on' });
      setApiState({ state: 'ok', message: `${result.latencyMs}ms · ${voices.length} 音色 · TTS 可用${result.version ? ` · ${result.version}` : ''}` });
      notify(`API、音色列表与 TTS 均正常（${voices.length} 个音色）`);
    } catch (error) {
      const message = cleanError(error, '连接失败');
      setApiState({ state: 'error', message });
      notify(message);
    }
  }, [notify, workspace.activeProfile]);

  const testedProfileRef = useRef('');
  useEffect(() => {
    if (!workspace.ready || !workspace.activeProfile || testedProfileRef.current === workspace.activeProfile.id) return;
    testedProfileRef.current = workspace.activeProfile.id;
    const profile = workspace.activeProfile;
    setApiState({ state: 'testing' });
    void bridge.testConnection(profile)
      .then((result) => setApiState({ state: 'ok', message: `${result.latencyMs}ms${result.version ? ` · ${result.version}` : ''}` }))
      .catch((error) => setApiState({ state: 'error', message: cleanError(error, '连接失败') }));
  }, [workspace.activeProfile, workspace.ready]);

  const addVoice = useCallback((voice: Voice) => {
    workspace.update((draft) => { draft.voices.push(voice); });
    notify('音色已添加');
  }, [notify, workspace]);

  const syncVoices = useCallback(async () => {
    if (!workspace.activeProfile) return;
    try {
      const referenceIds = await bridge.listVoices(workspace.activeProfile);
      workspace.update((draft) => {
        draft.voices = mergeServerVoices(draft.voices, referenceIds, () => id('voice'));
      });
      notify(`已同步 ${referenceIds.length} 个服务端音色`);
    } catch (error) {
      notify(cleanError(error, '同步音色失败'));
    }
  }, [notify, workspace]);

  const syncedProfileRef = useRef('');
  useEffect(() => {
    if (!workspace.ready || !workspace.activeProfile || syncedProfileRef.current === workspace.activeProfile.id) return;
    syncedProfileRef.current = workspace.activeProfile.id;
    void syncVoices();
  }, [workspace.activeProfile?.id, workspace.ready]);

  const previewVoice = useCallback(async (voice: Voice) => {
    if (!workspace.activeProfile) return;
    try {
      setVoicePreview({ voiceId: voice.id, loading: true });
      notify(`正在生成 ${voice.name} 的试听音频…`);
      const result = await bridge.generateSpeech(workspace.activeProfile, {
        text: '你好，这是一段音色试听。', reference_id: voice.providerId, format: 'wav',
        normalize: true, streaming: false, latency: workspace.snapshot.generation.latency,
        chunk_length: workspace.snapshot.generation.chunkLength, use_memory_cache: 'on',
      });
      setVoicePreview({ voiceId: voice.id, url: result.url, loading: false });
      notify(result.cached ? '试听已从缓存加载' : '试听音频已由 Fish TTS 生成');
    } catch (error) {
      setVoicePreview({ voiceId: voice.id, loading: false });
      notify(cleanError(error, '音色试听失败'));
    }
  }, [notify, workspace.activeProfile, workspace.snapshot.generation.chunkLength, workspace.snapshot.generation.latency]);

  const createVoice = useCallback(async (voice: Voice, audioPath?: string, transcript = '') => {
    if (audioPath && workspace.activeProfile) await bridge.addReference(workspace.activeProfile, { id: voice.providerId, text: transcript, audioPath });
    addVoice(audioPath ? { ...voice, tags: [...new Set([...voice.tags, '服务端'])] } : voice);
  }, [addVoice, workspace.activeProfile]);

  const renameVoice = useCallback(async (voice: Voice, nextProviderId: string) => {
    const value = nextProviderId.trim();
    if (!value || value === voice.providerId) return;
    if (workspace.activeProfile && voice.tags.includes('服务端')) {
      try { await bridge.renameReference(workspace.activeProfile, voice.providerId, value); }
      catch (error) { notify(cleanError(error, '重命名服务端音色失败')); throw error; }
    }
    workspace.update((draft) => {
      const target = draft.voices.find((item) => item.id === voice.id);
      if (target) target.providerId = value;
    });
    notify('音色 Reference ID 已更新');
  }, [notify, workspace]);

  const removeVoice = useCallback(async (voice: Voice) => {
    const fallback = workspace.snapshot.voices.find((item) => item.id !== voice.id);
    if (!fallback) { notify('至少保留一个音色'); return; }
    if (workspace.activeProfile && voice.tags.includes('服务端')) {
      try { await bridge.deleteReference(workspace.activeProfile, voice.providerId); }
      catch (error) { notify(cleanError(error, '删除服务端音色失败')); return; }
    }
    workspace.update((draft) => {
      remapDeletedVoice(draft.roles, draft.segments, voice.id, fallback.id);
      draft.voices = draft.voices.filter((item) => item.id !== voice.id);
    });
    notify('音色已删除');
  }, [notify, workspace]);

  const addRole = useCallback(() => {
    workspace.update((draft) => {
      const count = draft.roles.filter((role) => role.projectId === draft.activeProjectId).length;
      draft.roles.push({
        id: id('role'), projectId: draft.activeProjectId, name: `角色 ${count + 1}`,
        voiceId: draft.voices[count % Math.max(1, draft.voices.length)]?.id ?? '',
        avatar: count % 2 ? '/assets/avatar-male.png' : '/assets/avatar-female.png',
        color: count % 2 ? '#9fb9df' : '#efb0c8', description: '', muted: false, solo: false,
      });
    });
    notify('新角色已添加');
  }, [notify, workspace]);

  const resetWorkspace = useCallback(() => {
    const seed = createSeedWorkspace();
    workspace.setSnapshot(seed);
    void bridge.saveWorkspace(seed);
    setView('studio');
    setPlayheadMs(0);
    window.setTimeout(() => { syncedProfileRef.current = ''; void syncVoices(); }, 0);
    notify('示例工作区已恢复');
  }, [notify, syncVoices, workspace]);

  const processSelected = useCallback(async () => {
    if (!bridge.isDesktop) { notify('完整时间线导出需要桌面版 FFmpeg'); return; }
    const roleSolo = workspace.projectRoles.some((role) => role.solo);
    const media = workspace.snapshot.media.filter((asset) => asset.projectId === workspace.activeProject.id && isTimelineMediaClip(asset));
    const mediaSolo = media.some((asset) => asset.solo);
    const voiceInputs = workspace.projectSegments.flatMap((segment) => {
      const role = workspace.projectRoles.find((item) => item.id === segmentTrackId(segment));
      const providerId = workspace.snapshot.voices.find((voice) => voice.id === segment.voiceId)?.providerId;
      const fresh = providerId && workspace.activeProfile && segment.generationKey === segmentGenerationKey(workspace.activeProfile, workspace.snapshot.generation, segment, providerId);
      return segment.status !== 'ready' || !fresh || !segment.audioPath || !role || role.muted || (roleSolo && !role.solo) ? [] : [{ path: segment.audioPath, startMs: segment.startMs, durationMs: segment.durationMs, sourceOffsetMs: segment.sourceOffsetMs ?? 0, gain: 1 }];
    });
    const mediaInputs = media.flatMap((asset) => !asset.path || asset.muted || (mediaSolo && !asset.solo) ? [] : [{ path: asset.path, startMs: asset.startMs, durationMs: asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS, sourceOffsetMs: asset.sourceOffsetMs ?? 0, gain: asset.gain }]);
    const timelineInputs = [...voiceInputs, ...mediaInputs];
    if (!timelineInputs.length) { notify('时间线上没有可导出的已生成音频'); return; }
    const exportDuration = Math.max(...timelineInputs.map((input) => input.startMs + (input.durationMs ?? DEFAULT_MEDIA_DURATION_MS)));
    const defaultName = `${workspace.activeProject.name}.${workspace.snapshot.processing.format}`;
    const outputPath = await bridge.chooseExportPath(defaultName);
    if (!outputPath) return;
    const chain = workspace.snapshot.processing;
    const jobId = id('job');
    exportJobRef.current = jobId;
    const segmentId = workspace.activeSegment?.id ?? workspace.projectSegments[0]?.id ?? '';
    workspace.update((draft) => {
      draft.jobs.push({ id: jobId, projectId: draft.activeProjectId, segmentId, kind: 'export', status: 'running', progress: 0.05, createdAt: new Date().toISOString() });
    });
    try {
      await bridge.processMedia({
        outputPath, durationMs: exportDuration, timelineInputs,
        normalize: chain.enabled ? chain.normalize : undefined, denoise: chain.enabled ? chain.denoise : undefined, fade: chain.enabled ? chain.fade : undefined,
        format: chain.format, sampleRate: chain.sampleRate, bitrate: chain.bitrate,
      });
      workspace.update((draft) => {
        const job = draft.jobs.find((item) => item.id === jobId); if (job) { job.status = 'done'; job.progress = 1; }
        draft.media.push({ id: id('media'), projectId: draft.activeProjectId, name: outputPath.split('/').at(-1) ?? defaultName, path: outputPath, kind: 'output', size: 0, durationMs: exportDuration, startMs: 0, visibleOnTimeline: false, gain: 1, muted: false, solo: false });
      });
      exportJobRef.current = '';
      notify('完整时间线导出完成');
    } catch (error) {
      const message = error instanceof Error ? error.message : '导出失败';
      workspace.update((draft) => { const job = draft.jobs.find((item) => item.id === jobId); if (job) { job.status = 'error'; job.error = message; } });
      exportJobRef.current = '';
      notify(message);
    }
  }, [notify, workspace]);

  const value = {
    ...workspace, view, setView, settingsSection, setSettingsSection, search, setSearch, inspectorTab, setInspectorTab,
    toast, notify, apiState, updateState, playing, playheadMs, setPlayheadMs, looping, setLooping, volume, setVolume,
    timelineDuration, ffmpegProgress, selectProject, addProject, renameProject, deleteProject, addSegment,
    deleteSegment, generate, importScript, importAudio, testApi, addVoice,
    processSelected, togglePlayback, setPlaying, addRole, resetWorkspace,
    syncVoices, createVoice, renameVoice, removeVoice, previewVoice, voicePreview, importMedia,
  };
  return value;
}

type WorkbenchValue = ReturnType<typeof useWorkbenchValue>;
const WorkbenchContext = createContext<WorkbenchValue | null>(null);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  return <WorkbenchContext.Provider value={useWorkbenchValue()}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): WorkbenchValue {
  const value = useContext(WorkbenchContext);
  if (!value) throw new Error('WorkbenchProvider is missing');
  return value;
}
