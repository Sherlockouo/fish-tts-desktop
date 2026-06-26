import { AudioLines, Mic2, Plus, RefreshCw, Square, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { bridge } from '../../lib/bridge';
import { useWorkbench } from '../../state/WorkbenchContext';
import type { Role, Voice } from '../../types';
import { PageHeader } from '../shared';

export function VoicesView() {
  const app = useWorkbench();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [providerId, setProviderId] = useState('');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [audioPath, setAudioPath] = useState('');
  const [audioName, setAudioName] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordUrl, setRecordUrl] = useState('');
  const [roleOpen, setRoleOpen] = useState(false);
  const [roleName, setRoleName] = useState('');
  const [roleVoiceId, setRoleVoiceId] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);

  const close = () => {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    if (recordUrl) URL.revokeObjectURL(recordUrl);
    setOpen(false); setName(''); setProviderId(''); setDescription(''); setTranscript(''); setAudioPath(''); setAudioName(''); setRecording(false); setRecordUrl('');
  };
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '' });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = async () => {
        try {
          stream.getTracks().forEach((track) => track.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const filename = `${(providerId || name || 'voice').trim() || 'voice'}-${Date.now()}.webm`;
          const saved = await bridge.saveVoiceRecording({ name: filename, data: await blob.arrayBuffer(), type: blob.type });
          if (recordUrl) URL.revokeObjectURL(recordUrl);
          setAudioPath(saved.path); setAudioName(saved.name); setRecordUrl(saved.url ?? URL.createObjectURL(blob));
        } catch (error) { app.notify(error instanceof Error ? error.message : '录音保存失败'); }
        finally { setRecording(false); }
      };
      recorder.start();
      setRecording(true);
    } catch (error) { app.notify(error instanceof Error ? error.message : '无法开始录音'); }
  };
  const stopRecording = () => recorderRef.current?.state === 'recording' ? recorderRef.current.stop() : undefined;
  const submit = async () => {
    if (!name.trim() || !providerId.trim()) { app.notify('名称和参考 ID 不能为空'); return; }
    const voice: Voice = { id: `voice-${crypto.randomUUID()}`, name: name.trim(), providerId: providerId.trim(), language: '中文', description: description.trim() || '自定义参考音色', tags: ['自定义'] };
    try { await app.createVoice(voice, audioPath || undefined, transcript); close(); }
    catch (error) { app.notify(error instanceof Error ? error.message : '上传参考音色失败'); }
  };
  const openRoleModal = () => {
    setRoleVoiceId(app.snapshot.voices[0]?.id ?? '');
    setRoleName('');
    setRoleDescription('');
    setRoleOpen(true);
  };
  const submitRole = () => {
    const voiceId = roleVoiceId || app.snapshot.voices[0]?.id;
    if (!roleName.trim()) { app.notify('角色名称不能为空'); return; }
    if (!voiceId) { app.notify('请先添加一个音色'); return; }
    const index = app.projectRoles.length;
    const role: Role = {
      id: `role-${crypto.randomUUID()}`,
      projectId: app.activeProject.id,
      name: roleName.trim(),
      voiceId,
      avatar: index % 2 ? '/assets/avatar-female.png' : '/assets/avatar-male.png',
      color: ['#9b7cff', '#ff8fb8', '#6c9ab3', '#c89d66'][index % 4],
      description: roleDescription.trim() || '项目角色',
      muted: false,
      solo: false,
    };
    app.update((draft) => { draft.roles.push(role); });
    setRoleOpen(false);
    app.notify('角色已添加');
  };

  return <div className="library-page">
    <PageHeader title="角色与声音" description="统一管理项目角色、参考音色与 Fish Speech 服务端声音。" actions={<><button className="secondary-button" type="button" onClick={() => void app.syncVoices()}><RefreshCw size={15} /> 同步服务端</button><button className="primary-button" type="button" onClick={() => setOpen(true)} data-testid="add-voice"><Plus size={16} /> 添加音色</button></>} />
    <section className="role-strip"><h2>当前项目角色</h2><div>{app.projectRoles.map((role) => { const voice = app.snapshot.voices.find((item) => item.id === role.voiceId); return <article key={role.id}><img src={role.avatar} alt="" /><div><b>{role.name}</b><span>{voice?.name || '未绑定音色'}</span></div><button type="button" onClick={() => app.setView('roles')}>编辑</button></article>; })}<button className="add-role" type="button" onClick={openRoleModal}><Plus size={18} /> 添加角色</button></div></section>
    <section className="voice-library"><div className="section-heading"><div><h2>声音库</h2><span>{app.snapshot.voices.length} 个音色</span></div></div>{app.snapshot.voices.length ? <div className="voice-grid">{app.snapshot.voices.map((voice, index) => <VoiceCard voice={voice} index={index} key={voice.id} />)}</div> : <div className="empty-state"><Mic2 size={28} /><h3>还没有音色</h3><p>同步服务端或添加参考音色。</p></div>}</section>
    {open ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) close(); }}><form className="modal" onSubmit={(event) => { event.preventDefault(); void submit(); }}><div className="modal-title"><div><Mic2 size={20} /><div><h2>添加参考音色</h2><p>可登记已有 ID，或上传参考音频到当前 Fish TTS 服务。</p></div></div></div><label className="stack-field"><span>显示名称</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：温柔女声" /></label><label className="stack-field"><span>Reference ID</span><input value={providerId} onChange={(event) => setProviderId(event.target.value)} placeholder="Fish Speech reference_id" /></label><label className="stack-field"><span>描述</span><input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="适合的内容和声音特点" /></label><label className="stack-field"><span>参考文本</span><textarea value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder="参考音频中准确说出的文字" /></label><div className="reference-upload"><button className="secondary-button" type="button" onClick={async () => { const files = await bridge.importFiles('voice'); setAudioPath(files[0]?.path ?? ''); setAudioName(files[0]?.name ?? ''); }}><Upload size={15} /> 选择参考音频</button><button className="secondary-button" type="button" onClick={recording ? stopRecording : startRecording}>{recording ? <Square size={14} /> : <Mic2 size={15} />} {recording ? '停止录音' : '直接录音'}</button><span>{audioName || '不选择则只登记 ID'}</span></div>{recordUrl ? <audio className="voice-preview" src={recordUrl} controls /> : null}<div className="modal-actions"><button className="secondary-button" type="button" onClick={close}>取消</button><button className="primary-button" type="submit">保存音色</button></div></form></div> : null}
    {roleOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setRoleOpen(false); }}><form className="modal" onSubmit={(event) => { event.preventDefault(); submitRole(); }}><div className="modal-title"><div><Plus size={20} /><div><h2>添加项目角色</h2><p>角色只决定轨道归属；已存在 clip 的音色不会被自动覆盖。</p></div></div></div><label className="stack-field"><span>角色名称</span><input autoFocus value={roleName} onChange={(event) => setRoleName(event.target.value)} placeholder="例如：旁白 / 佐伯" /></label><label className="stack-field"><span>默认音色</span><select value={roleVoiceId} onChange={(event) => setRoleVoiceId(event.target.value)}>{app.snapshot.voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}</select></label><label className="stack-field"><span>角色说明</span><input value={roleDescription} onChange={(event) => setRoleDescription(event.target.value)} placeholder="这个角色的声音特点或用途" /></label><div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setRoleOpen(false)}>取消</button><button className="primary-button" type="submit">保存角色</button></div></form></div> : null}
  </div>;
}

function VoiceCard({ voice, index }: { voice: Voice; index: number }) {
  const app = useWorkbench();
  const [providerId, setProviderId] = useState(voice.providerId);
  useEffect(() => setProviderId(voice.providerId), [voice.providerId]);
  const patch = (values: Partial<Voice>) => app.update((draft) => { const target = draft.voices.find((item) => item.id === voice.id); if (target) Object.assign(target, values); });
  const commitProviderId = async () => {
    const next = providerId.trim();
    if (!next) { setProviderId(voice.providerId); app.notify('Reference ID 不能为空'); return; }
    try { await app.renameVoice(voice, next); } catch { setProviderId(voice.providerId); }
  };
  return <article className="voice-card"><img src={index % 2 ? '/assets/avatar-female.png' : '/assets/avatar-male.png'} alt="" /><div className="voice-card-main"><div><input className="voice-name-input" aria-label={`${voice.name} 显示名称`} value={voice.name} onChange={(event) => patch({ name: event.target.value })} /><span>{voice.language}</span></div><input className="voice-description-input" aria-label={`${voice.name} 描述`} value={voice.description} onChange={(event) => patch({ description: event.target.value })} /><label className="voice-provider"><span>Reference ID</span><input aria-label={`${voice.name} Reference ID`} value={providerId} onChange={(event) => setProviderId(event.target.value)} onBlur={() => void commitProviderId()} /></label><div className="tag-list">{voice.tags.map((tag) => <small key={tag}>{tag}</small>)}</div>{app.voicePreview.voiceId === voice.id && app.voicePreview.url ? <audio className="voice-preview" src={app.voicePreview.url} controls autoPlay /> : null}</div><div className="voice-card-actions"><button type="button" disabled={app.voicePreview.voiceId === voice.id && app.voicePreview.loading} onClick={() => void app.previewVoice(voice)}><AudioLines size={15} /> {app.voicePreview.voiceId === voice.id && app.voicePreview.loading ? '生成中' : '试听'}</button><button type="button" aria-label={`删除 ${voice.name}`} onClick={() => void app.removeVoice(voice)}><Trash2 size={15} /></button></div></article>;
}
