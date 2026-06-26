import { ChevronDown, Copy, Headphones, Lock, PanelRightClose, Sparkles, Trash2 } from 'lucide-react';
import { previewFfmpeg, useWorkbench } from '../state/WorkbenchContext';
import { invalidateSegmentGeneration } from '../features/library-utils';

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button className={`switch ${checked ? 'on' : ''}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}><i /></button>;
}

function RangeField({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void }) {
  return <label className="range-field"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /><output>{value}{unit}</output></label>;
}

export function Inspector({ onCollapse = () => undefined }: { onCollapse?: () => void }) {
  const app = useWorkbench();
  const segment = app.activeSegment;
  const role = app.projectRoles.find((item) => item.id === segment?.roleId);
  const voice = app.snapshot.voices.find((item) => item.id === segment?.voiceId);
  const chain = app.snapshot.processing;
  const patchChain = (recipe: (draft: typeof chain) => void) => app.update((draft) => recipe(draft.processing));
  if (!segment) return <aside className="inspector"><div className="empty-inspector">选择一个片段开始编辑</div></aside>;

  return (
    <aside className="inspector" data-testid="inspector">
      <div className="inspector-tabs" role="tablist">
        {([['segment', '片段编辑'], ['voice', '语音设置'], ['advanced', '高级设置']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={app.inspectorTab === id} onClick={() => app.setInspectorTab(id)}>{label}</button>
        ))}
        <button type="button" aria-label="折叠右侧编辑栏" onClick={onCollapse}><PanelRightClose size={14} /></button>
      </div>

      {app.inspectorTab === 'segment' ? (
        <div className="inspector-scroll">
          <section className="inspector-section segment-editor">
            <div className="section-title"><div><b>片段 {String(segment.index).padStart(3, '0')}</b><span>{segment.startMs.toString().padStart(8, '0')} – {segment.durationMs}ms</span></div><button className={`icon-button subtle ${segment.locked ? 'active' : ''}`} type="button" aria-label={segment.locked ? '解锁片段' : '锁定片段'} aria-pressed={Boolean(segment.locked)} onClick={() => app.patchSegment(segment.id, { locked: !segment.locked })}><Lock size={15} /></button></div>
            <textarea value={segment.text} onChange={(event) => app.patchSegment(segment.id, { text: event.target.value, status: 'draft' })} maxLength={5000} aria-label="片段文本" data-testid="segment-text" />
            <div className="textarea-meta"><span>{segment.text.length}/5000</span><button type="button" onClick={() => app.patchSegment(segment.id, { text: '' })}><Trash2 size={13} /> 清空</button></div>
          </section>

          <section className="inspector-section">
            <h3>角色与语音 <ChevronDown size={14} /></h3>
            <label className="field"><span>角色</span><select value={segment.roleId} onChange={(event) => app.patchSegment(segment.id, { roleId: event.target.value })}>{app.projectRoles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="field"><span>语音</span><select value={segment.voiceId} onChange={(event) => app.patchSegment(segment.id, { voiceId: event.target.value, status: 'draft' })}>{app.snapshot.voices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="listen-button" type="button" disabled={app.voicePreview.voiceId === voice?.id && app.voicePreview.loading} onClick={() => voice && void app.previewVoice(voice)}><Headphones size={14} /> {app.voicePreview.voiceId === voice?.id && app.voicePreview.loading ? '生成中' : '试听'}</button></label>
            {app.voicePreview.voiceId === voice?.id && app.voicePreview.url ? <audio className="inspector-audio" src={app.voicePreview.url} controls autoPlay /> : null}
          </section>

          <section className="inspector-section">
            <h3>生成参数 <ChevronDown size={14} /></h3>
            <label className="field"><span>模型</span><select value={app.activeProfile.model} onChange={(event) => app.update((draft) => { const profile = draft.apiProfiles.find((item) => item.id === draft.activeProfileId); if (profile) profile.model = event.target.value; draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })}><option value="fish-speech-1.5">Fish Speech 1.5（中文）</option><option value="fish-speech-1.5-multi">Fish Speech 1.5（多语）</option></select></label>
            <RangeField label="Temperature" value={segment.temperature} min={0.1} max={1} step={0.05} onChange={(temperature) => app.patchSegment(segment.id, { temperature, status: 'draft' })} />
            <RangeField label="Top P" value={segment.topP} min={0.1} max={1} step={0.05} onChange={(topP) => app.patchSegment(segment.id, { topP, status: 'draft' })} />
            <RangeField label="重复惩罚" value={segment.repetitionPenalty} min={0.9} max={2} step={0.05} onChange={(repetitionPenalty) => app.patchSegment(segment.id, { repetitionPenalty, status: 'draft' })} />
            <button className="full-button" type="button" onClick={() => void app.generate([segment.id])}><Sparkles size={15} /> 生成当前片段</button>
          </section>

          <section className="inspector-section processing-section">
            <h3><span>后期处理（FFmpeg）</span><Switch checked={chain.enabled} onChange={(value) => patchChain((draft) => { draft.enabled = value; })} label="启用 FFmpeg 后期处理" /></h3>
            <label className="field"><span>预设</span><select value={chain.preset} onChange={(event) => patchChain((draft) => { draft.preset = event.target.value; })}><option>广播级 · 语音增强</option><option>播客 · 自然动态</option><option>有声书 · 温暖人声</option><option>不处理</option></select></label>
            <div className="processor-grid">
              <label><Switch checked={chain.denoise.enabled} onChange={(value) => patchChain((draft) => { draft.denoise.enabled = value; })} label="降噪" /> 降噪</label>
              <label><Switch checked={chain.normalize.enabled} onChange={(value) => patchChain((draft) => { draft.normalize.enabled = value; })} label="响度标准化" /> 响度标准化</label>
              <label><Switch checked={chain.fade.enabled} onChange={(value) => patchChain((draft) => { draft.fade.enabled = value; })} label="淡入淡出" /> 淡入淡出</label>
              <label><Switch checked={chain.mix.enabled} onChange={(value) => patchChain((draft) => { draft.mix.enabled = value; })} label="背景混音" /> 背景混音</label>
            </div>
            <div className="command-preview"><code>{previewFfmpeg(app.snapshot, segment)}</code><button type="button" aria-label="复制 FFmpeg 命令" onClick={() => { void navigator.clipboard.writeText(previewFfmpeg(app.snapshot, segment)); app.notify('FFmpeg 命令已复制'); }}><Copy size={14} /></button></div>
            <div className="output-row"><label><span>输出文件名</span><input value={`${String(segment.index).padStart(3, '0')}_${segment.text.slice(0, 8)}.${chain.format}`} readOnly /></label><label><span>格式</span><select value={chain.format} onChange={(event) => patchChain((draft) => { draft.format = event.target.value as typeof draft.format; })}><option value="wav">WAV</option><option value="mp3">MP3</option><option value="flac">FLAC</option><option value="opus">Opus</option></select></label></div>
          </section>
        </div>
      ) : app.inspectorTab === 'voice' ? (
        <div className="inspector-scroll"><section className="inspector-section"><h3>当前语音</h3><div className="voice-summary"><img src={role?.avatar} alt="" /><div><b>{voice?.providerId ?? voice?.name}</b><span>{role?.name ?? '未绑定角色'} · {voice?.language ?? '未知'}</span></div><button className="listen-button" type="button" disabled={!voice || app.voicePreview.loading} onClick={() => voice && void app.previewVoice(voice)}><Headphones size={14} />试听</button></div><label className="field"><span>参考 ID</span><input value={voice?.providerId ?? ''} readOnly /></label><button className="full-button" type="button" onClick={() => app.setView('voices')}>打开声音库</button></section></div>
      ) : (
        <div className="inspector-scroll"><section className="inspector-section"><h3>高级生成参数</h3><label className="field"><span>Chunk length</span><input type="number" value={app.snapshot.generation.chunkLength} onChange={(event) => app.update((draft) => { draft.generation.chunkLength = Math.max(50, Number(event.target.value)); draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })} /></label><label className="field"><span>Seed</span><input type="number" placeholder="随机" value={app.snapshot.generation.seed ?? ''} onChange={(event) => app.update((draft) => { draft.generation.seed = event.target.value ? Number(event.target.value) : undefined; draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })} /></label><label className="field"><span>Latency</span><select value={app.snapshot.generation.latency} onChange={(event) => app.update((draft) => { draft.generation.latency = event.target.value as 'normal' | 'balanced'; draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })}><option value="balanced">Balanced</option><option value="normal">Normal</option></select></label><label className="field"><span>流式生成</span><Switch checked={app.snapshot.generation.streaming} onChange={(value) => app.update((draft) => { draft.generation.streaming = value; draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })} label="流式生成" /></label></section></div>
      )}
    </aside>
  );
}
