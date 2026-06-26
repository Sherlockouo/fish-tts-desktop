import { Activity, Download, Gauge, HardDrive, KeyRound, Mic2, Plus, RotateCcw, Save, Server, Settings2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { bridge } from '../../lib/bridge';
import { useWorkbench } from '../../state/WorkbenchContext';
import type { ApiProfile } from '../../types';
import { invalidateSegmentGeneration } from '../library-utils';
import { PageHeader } from '../shared';

const newProfile = (index: number): ApiProfile => ({
  id: `api-${crypto.randomUUID()}`, name: `API 配置 ${index}`, baseUrl: 'http://127.0.0.1:8080', model: 'fish-speech-1.5', timeoutMs: 120000,
  healthPath: '/v1/health', voicesPath: '/v1/references/list', ttsPath: '/v1/tts', addVoicePath: '/v1/references/add', deleteVoicePath: '/v1/references/delete', updateVoicePath: '/v1/references/update',
});

function SettingsNavigation() {
  const app = useWorkbench();
  const items = [['api', 'API 与模型', Server], ['generation', '生成默认值', Settings2], ['storage', '本地存储', HardDrive], ['updates', '应用更新', Download]] as const;
  return <aside className="settings-nav">{items.map(([id, label, Icon]) => <button key={id} className={app.settingsSection === id ? 'active' : ''} type="button" onClick={() => app.setView('settings', id)} data-testid={`settings-${id}`}><Icon size={16} /> {label}</button>)}</aside>;
}

function ProfileEditor({ profile }: { profile: ApiProfile }) {
  const app = useWorkbench();
  const patch = (values: Partial<ApiProfile>) => app.update((draft) => {
    const target = draft.apiProfiles.find((item) => item.id === profile.id);
    if (target) Object.assign(target, values);
    if (profile.id === draft.activeProfileId && ['baseUrl', 'model', 'ttsPath'].some((key) => key in values)) draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration);
  });
  const remove = () => app.update((draft) => {
    draft.apiProfiles = draft.apiProfiles.filter((item) => item.id !== profile.id);
    draft.activeProfileId = draft.apiProfiles[0]?.id ?? '';
  });
  const save = async () => {
    try { await bridge.saveWorkspace(app.snapshot); app.notify('设置已保存'); }
    catch (error) { app.notify(error instanceof Error ? error.message : '保存设置失败'); }
  };
  return <div className="settings-panel"><div className="settings-panel-title"><div><Server size={19} /><div><h2>Fish TTS API</h2><p>支持 Fish Speech 自托管服务与兼容 API。</p></div></div><span className={`api-indicator ${app.apiState.state}`}>{app.apiState.state === 'ok' ? '已连接' : app.apiState.state === 'testing' ? '连接中' : app.apiState.state === 'error' ? '连接失败' : '未测试'}</span></div>{app.apiState.message ? <p className={app.apiState.state === 'error' ? 'setting-error' : ''}>{app.apiState.message}</p> : null}<div className="settings-form"><label className="stack-field wide"><span>配置名称</span><input value={profile.name} onChange={(event) => patch({ name: event.target.value })} /></label><label className="stack-field wide"><span>Base URL</span><input value={profile.baseUrl} onChange={(event) => patch({ baseUrl: event.target.value })} placeholder="http://127.0.0.1:8080" /></label><label className="stack-field"><span>API Token</span><div className="input-with-icon"><KeyRound size={15} /><input type="password" value={profile.apiKey ?? ''} onChange={(event) => patch({ apiKey: event.target.value })} placeholder="可选" /></div></label><label className="stack-field"><span>模型</span><input value={profile.model} onChange={(event) => patch({ model: event.target.value })} /></label><label className="stack-field"><span>Health Path</span><input value={profile.healthPath} onChange={(event) => patch({ healthPath: event.target.value })} /></label><label className="stack-field"><span>TTS Path</span><input value={profile.ttsPath} onChange={(event) => patch({ ttsPath: event.target.value })} /></label><label className="stack-field"><span>Voices Path</span><input value={profile.voicesPath} onChange={(event) => patch({ voicesPath: event.target.value })} /></label><label className="stack-field"><span>超时（ms）</span><input type="number" min="1000" value={profile.timeoutMs} onChange={(event) => patch({ timeoutMs: Number(event.target.value) })} /></label></div><div className="settings-panel-actions">{app.snapshot.apiProfiles.length > 1 ? <button className="secondary-button danger" type="button" onClick={remove}><Trash2 size={15} /> 删除</button> : null}<span /><button className="secondary-button" type="button" disabled={app.apiState.state === 'testing'} onClick={() => void app.testApi(profile)} data-testid="test-api"><Activity size={15} /> 测试连接</button><button className="primary-button" type="button" onClick={() => void save()}><Save size={15} /> 保存配置</button></div></div>;
}

function ApiSettings() {
  const app = useWorkbench();
  const profile = app.activeProfile;
  const add = () => app.update((draft) => { const next = newProfile(draft.apiProfiles.length + 1); draft.apiProfiles.push(next); draft.activeProfileId = next.id; draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); });
  return <><div className="profile-tabs">{app.snapshot.apiProfiles.map((item) => <button type="button" className={item.id === app.snapshot.activeProfileId ? 'active' : ''} key={item.id} onClick={() => app.update((draft) => { draft.activeProfileId = item.id; draft.segments.filter((segment) => segment.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); })}><Server size={14} /> {item.name}</button>)}<button type="button" onClick={add}><Plus size={14} /> 添加 API</button></div>{profile ? <><ProfileEditor profile={profile} /><div className="settings-panel compact"><div className="settings-panel-title"><div><Mic2 size={19} /><div><h2>参考音色端点</h2><p>音色生成、重命名与删除请求的兼容路径。</p></div></div></div><div className="settings-form"><EndpointField label="Add Voice Path" value={profile.addVoicePath} onChange={(addVoicePath) => patchProfile(app, profile.id, { addVoicePath })} /><EndpointField label="Update Voice Path" value={profile.updateVoicePath} onChange={(updateVoicePath) => patchProfile(app, profile.id, { updateVoicePath })} /><EndpointField label="Delete Voice Path" value={profile.deleteVoicePath} onChange={(deleteVoicePath) => patchProfile(app, profile.id, { deleteVoicePath })} /></div></div></> : <div className="empty-state"><Server size={28} /><h3>还没有 API 配置</h3><button className="primary-button" type="button" onClick={add}><Plus size={14} /> 添加 API</button></div>}</>;
}

function patchProfile(app: ReturnType<typeof useWorkbench>, id: string, values: Partial<ApiProfile>) {
  app.update((draft) => { const target = draft.apiProfiles.find((item) => item.id === id); if (target) Object.assign(target, values); });
}

function EndpointField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="stack-field"><span>{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

function GenerationSettings() {
  const app = useWorkbench();
  const patchGeneration = (recipe: (generation: typeof app.snapshot.generation) => void) => app.update((draft) => { recipe(draft.generation); draft.segments.filter((item) => item.projectId === draft.activeProjectId).forEach(invalidateSegmentGeneration); });
  return <div className="settings-panel"><div className="settings-panel-title"><div><Settings2 size={19} /><div><h2>生成与后期默认值</h2><p>新片段与批量生成任务会使用这些参数。</p></div></div></div><div className="settings-form"><label className="stack-field"><span>延迟策略</span><select value={app.snapshot.generation.latency} onChange={(event) => patchGeneration((generation) => { generation.latency = event.target.value as 'normal' | 'balanced'; })}><option value="balanced">Balanced</option><option value="normal">Normal</option></select></label><label className="stack-field"><span>Chunk length</span><input type="number" min="1" value={app.snapshot.generation.chunkLength} onChange={(event) => patchGeneration((generation) => { generation.chunkLength = Number(event.target.value); })} /></label><label className="stack-field"><span>随机种子</span><input type="number" value={app.snapshot.generation.seed ?? ''} onChange={(event) => patchGeneration((generation) => { generation.seed = event.target.value ? Number(event.target.value) : undefined; })} /></label><label className="stack-field inline-check"><span>流式生成</span><input type="checkbox" checked={app.snapshot.generation.streaming} onChange={(event) => patchGeneration((generation) => { generation.streaming = event.target.checked; })} /></label><label className="stack-field"><span>输出格式</span><select value={app.snapshot.processing.format} onChange={(event) => app.update((draft) => { draft.processing.format = event.target.value as typeof draft.processing.format; })}><option value="wav">WAV</option><option value="mp3">MP3</option><option value="flac">FLAC</option><option value="opus">Opus</option></select></label><label className="stack-field"><span>采样率</span><select value={app.snapshot.processing.sampleRate} onChange={(event) => app.update((draft) => { draft.processing.sampleRate = Number(event.target.value) as 44100 | 48000; })}><option value="48000">48 kHz</option><option value="44100">44.1 kHz</option></select></label><label className="stack-field"><span>响度目标 LUFS</span><input type="number" value={app.snapshot.processing.normalize.targetLufs} onChange={(event) => app.update((draft) => { draft.processing.normalize.targetLufs = Number(event.target.value); })} /></label><label className="stack-field"><span>背景混音增益</span><input type="number" min="0" max="1" step="0.05" value={app.snapshot.processing.mix.backgroundGain} onChange={(event) => app.update((draft) => { draft.processing.mix.backgroundGain = Number(event.target.value); })} /></label></div></div>;
}

function StorageSettings() {
  const app = useWorkbench();
  const [paths, setPaths] = useState<Record<string, string>>({});
  const [stats, setStats] = useState({ entries: 0, bytes: 0 });
  const [error, setError] = useState('');
  useEffect(() => { void Promise.all([bridge.getWorkspacePaths(), bridge.cacheStats()]).then(([nextPaths, nextStats]) => { setPaths(nextPaths); setStats(nextStats); }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : '读取存储信息失败')); }, []);
  const clear = async () => { try { setStats(await bridge.clearCache()); app.notify('TTS 音频缓存已清空'); } catch (reason) { app.notify(reason instanceof Error ? reason.message : '清空缓存失败'); } };
  return <><div className="settings-panel"><div className="settings-panel-title"><div><HardDrive size={19} /><div><h2>固定本地目录</h2><p>导入文件会复制归档，路径与元数据保存到 SQLite。</p></div></div><span className="desktop-badge">{bridge.isDesktop ? '桌面模式' : '浏览器验证模式'}</span></div>{error ? <p className="setting-error">{error}</p> : null}<div className="path-list">{Object.entries(paths).map(([name, value]) => <div key={name}><b>{name}</b><code>{value}</code></div>)}</div></div><div className="settings-panel compact"><div className="settings-panel-title"><div><Gauge size={19} /><div><h2>TTS 音频缓存</h2><p>键为 API、模型、音色、文本和生成参数的稳定哈希。</p></div></div><button className="secondary-button danger" type="button" onClick={() => void clear()} data-testid="clear-cache"><Trash2 size={14} /> 清空缓存</button></div><div className="cache-stats"><b>{stats.entries}</b><span>条缓存</span><b>{(stats.bytes / 1_000_000).toFixed(2)} MB</b><span>硬盘占用</span></div></div><button className="secondary-button" type="button" onClick={app.resetWorkspace}><RotateCcw size={15} /> 恢复示例数据库</button></>;
}

function UpdateSettings() {
  const app = useWorkbench();
  const label = app.updateState.state === 'checking' ? '正在检查…' : app.updateState.state === 'available' ? `发现 ${app.updateState.version}` : app.updateState.state === 'ready' ? '重启并安装' : app.updateState.state === 'downloading' ? `下载 ${Math.round(app.updateState.progress)}%` : app.updateState.state === 'current' ? '已是最新版' : '检查更新';
  const action = () => { if (app.updateState.state === 'available') void bridge.downloadUpdate(); else if (app.updateState.state === 'ready') void bridge.installUpdate(); else void bridge.checkForUpdates(); };
  return <div className="settings-panel"><div className="settings-panel-title"><div><Download size={19} /><div><h2>GitHub Releases 更新</h2><p>检查、下载并在重启后安装签名桌面版本。</p></div></div><button className="primary-button" type="button" onClick={action} data-testid="check-update"><Download size={15} /> {label}</button></div>{app.updateState.state === 'error' ? <p className="setting-error">{app.updateState.message}</p> : null}</div>;
}

export function SettingsView() {
  const app = useWorkbench();
  return <div className="library-page settings-page"><PageHeader title="设置" description="API、生成、本地目录、缓存与 GitHub 更新拥有独立 URL。" /><div className="settings-layout"><SettingsNavigation /><main>{app.settingsSection === 'api' ? <ApiSettings /> : app.settingsSection === 'generation' ? <GenerationSettings /> : app.settingsSection === 'storage' ? <StorageSettings /> : <UpdateSettings />}</main></div></div>;
}
