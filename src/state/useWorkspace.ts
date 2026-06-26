import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bridge } from '../lib/bridge';
import { createSeedWorkspace } from '../data/seed';
import { generationFieldsChanged, invalidateSegmentGeneration } from '../features/library-utils';
import type { MediaAsset, Segment, WorkspaceSnapshot } from '../types';

type SaveState = { state: 'loading' | 'saving' | 'saved' | 'error'; message?: string };

function normalizeMediaAssets(media: MediaAsset[]): MediaAsset[] {
  return media.flatMap((asset) => {
    const normalized = {
      ...asset,
      startMs: asset.startMs ?? 0,
      gain: asset.gain ?? 1,
      muted: asset.muted ?? false,
      solo: asset.solo ?? false,
      locked: asset.locked ?? false,
    };
    if (normalized.sourceAssetId || normalized.kind === 'output' || normalized.kind === 'reference') {
      return [{ ...normalized, visibleOnTimeline: normalized.visibleOnTimeline ?? false }];
    }
    if (normalized.visibleOnTimeline === true && ['music', 'effect'].includes(normalized.kind)) {
      return [
        { ...normalized, visibleOnTimeline: false, startMs: 0, muted: false, solo: false, locked: false, sourceOffsetMs: undefined },
        { ...normalized, id: `${normalized.id}-clip`, sourceAssetId: normalized.id, visibleOnTimeline: true },
      ];
    }
    return [{ ...normalized, visibleOnTimeline: false }];
  });
}

function normalizeSegments(segments: Segment[]): Segment[] {
  return segments.map((segment) => ({
    ...segment,
    trackId: segment.trackId ?? segment.roleId,
    temperature: segment.temperature ?? 0.8,
    topP: segment.topP ?? 0.8,
    repetitionPenalty: segment.repetitionPenalty ?? 1.1,
  }));
}

export function useWorkspace() {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(() => createSeedWorkspace());
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>({ state: 'loading' });
  const [loadFailed, setLoadFailed] = useState(false);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    void bridge.loadWorkspace().then((stored) => {
      if (stored?.schemaVersion === 2) {
        const defaults = createSeedWorkspace();
        const legacy = stored as WorkspaceSnapshot & { generation?: WorkspaceSnapshot['generation']; processing: WorkspaceSnapshot['processing'] & { mix?: WorkspaceSnapshot['processing']['mix'] } };
        setSnapshot({
          ...stored,
          generation: legacy.generation ?? defaults.generation,
          processing: { ...defaults.processing, ...legacy.processing, mix: legacy.processing.mix ?? defaults.processing.mix },
          segments: normalizeSegments(stored.segments),
          roles: stored.roles.map((role) => ({ ...role, description: role.description ?? '', muted: role.muted ?? false, solo: role.solo ?? false, locked: role.locked ?? false })),
          scripts: stored.scripts ?? defaults.scripts,
          media: normalizeMediaAssets(stored.media),
          apiProfiles: stored.apiProfiles.map((profile) => ({ ...profile, addVoicePath: profile.addVoicePath ?? '/v1/references/add', deleteVoicePath: profile.deleteVoicePath ?? '/v1/references/delete', updateVoicePath: profile.updateVoicePath ?? '/v1/references/update' })),
        });
      }
      setReady(true);
      setSaveState({ state: 'saved' });
    }).catch((error) => {
      setReady(true);
      setLoadFailed(true);
      setSaveState({ state: 'error', message: error instanceof Error ? error.message : '工作区加载失败' });
    });
  }, []);

  useEffect(() => {
    if (!ready || loadFailed || !snapshot.preferences.autoSave) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      setSaveState({ state: 'saving' });
      void bridge.saveWorkspace(snapshot)
        .then(() => setSaveState({ state: 'saved' }))
        .catch((error) => setSaveState({ state: 'error', message: error instanceof Error ? error.message : '保存失败' }));
    }, 180);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [loadFailed, ready, snapshot]);

  const saveNow = useCallback(async () => {
    setSaveState({ state: 'saving' });
    try { await bridge.saveWorkspace(snapshot); setSaveState({ state: 'saved' }); }
    catch (error) { const message = error instanceof Error ? error.message : '保存失败'; setSaveState({ state: 'error', message }); throw error; }
  }, [snapshot]);

  const update = useCallback((recipe: (draft: WorkspaceSnapshot) => void) => {
    setSnapshot((current) => {
      const next = structuredClone(current);
      recipe(next);
      return next;
    });
  }, []);

  const activeProject = useMemo(
    () => snapshot.projects.find((project) => project.id === snapshot.activeProjectId) ?? snapshot.projects[0],
    [snapshot.activeProjectId, snapshot.projects],
  );
  const projectSegments = useMemo(
    () => snapshot.segments.filter((segment) => segment.projectId === activeProject.id).sort((a, b) => a.index - b.index),
    [activeProject.id, snapshot.segments],
  );
  const projectRoles = useMemo(
    () => snapshot.roles.filter((role) => role.projectId === activeProject.id),
    [activeProject.id, snapshot.roles],
  );
  const activeSegment = snapshot.segments.find((segment) => segment.id === snapshot.activeSegmentId) ?? projectSegments[0];
  const activeProfile = snapshot.apiProfiles.find((profile) => profile.id === snapshot.activeProfileId) ?? snapshot.apiProfiles[0];

  const patchSegment = useCallback((id: string, values: Partial<Segment>) => {
    update((draft) => {
      const target = draft.segments.find((segment) => segment.id === id);
      if (target) {
        Object.assign(target, values);
        if (generationFieldsChanged(values)) invalidateSegmentGeneration(target);
      }
    });
  }, [update]);

  return { snapshot, setSnapshot, update, ready, saveState, saveNow, loadFailed, activeProject, projectSegments, projectRoles, activeSegment, activeProfile, patchSegment };
}
