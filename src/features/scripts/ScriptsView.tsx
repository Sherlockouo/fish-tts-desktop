import { FileAudio, Plus, Save, Sparkles, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { bridge } from '../../lib/bridge';
import { useWorkbench } from '../../state/WorkbenchContext';
import { scriptLines } from '../library-utils';
import { PageHeader } from '../shared';
import { replaceProjectSegmentsFromLines } from '../timeline/operations';

export function ScriptsView() {
  const app = useWorkbench();
  const scripts = app.snapshot.scripts.filter((script) => script.projectId === app.activeProject.id);
  const [selectedId, setSelectedId] = useState(scripts[0]?.id ?? '');
  const selected = scripts.find((script) => script.id === selectedId) ?? scripts[0];
  const [name, setName] = useState(selected?.name ?? '');
  const [content, setContent] = useState(selected?.content ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!selectedId && scripts[0]) setSelectedId(scripts[0].id); }, [scripts, selectedId]);
  useEffect(() => { setName(selected?.name ?? ''); setContent(selected?.content ?? ''); }, [selected?.id]);

  const addScript = async () => {
    setSaving(true);
    try {
      const file = await bridge.saveScript({ name: '未命名剧本.md', content: '' });
      const now = new Date().toISOString();
      const id = `script-${crypto.randomUUID()}`;
      app.update((draft) => { draft.scripts.push({ id, projectId: draft.activeProjectId, name: file.name, path: file.path, content: '', createdAt: now, updatedAt: now }); });
      setSelectedId(id);
      app.notify('剧本已创建');
    } catch (error) { app.notify(error instanceof Error ? error.message : '创建剧本失败'); }
    finally { setSaving(false); }
  };

  const saveScript = async () => {
    if (!selected || !name.trim()) { app.notify('剧本名称不能为空'); return false; }
    setSaving(true);
    try {
      const file = await bridge.saveScript({ path: selected.path || undefined, name: name.trim(), content });
      app.update((draft) => {
        const target = draft.scripts.find((script) => script.id === selected.id);
        if (target) Object.assign(target, { name: file.name, path: file.path, content, updatedAt: new Date().toISOString() });
      });
      setName(file.name);
      app.notify('剧本文件已保存');
      return true;
    } catch (error) { app.notify(error instanceof Error ? error.message : '保存剧本失败'); return false; }
    finally { setSaving(false); }
  };

  const deleteScript = async () => {
    if (!selected) return;
    const nextId = scripts.find((script) => script.id !== selected.id)?.id ?? '';
    setSaving(true);
    try {
      if (selected.path) await bridge.deleteWorkspaceFile(selected.path);
      app.update((draft) => {
        draft.scripts = draft.scripts.filter((script) => script.id !== selected.id);
      });
      setSelectedId(nextId);
      app.notify('剧本及本地文件已删除');
    } catch (error) { app.notify(error instanceof Error ? error.message : '删除剧本失败'); }
    finally { setSaving(false); }
  };

  const applyToSegments = async () => {
    if (!selected || !await saveScript()) return;
    const lines = scriptLines(content);
    if (!lines.length) { app.notify('剧本没有可用台词'); return; }
    app.update((draft) => {
      replaceProjectSegmentsFromLines(draft, draft.activeProjectId, lines, () => `segment-${crypto.randomUUID()}`);
    });
    app.notify(`已生成 ${lines.length} 个分镜片段`);
  };

  return <div className="library-page">
    <PageHeader title="剧本库" description="剧本文件归档到固定本地目录，内容与元数据同步保存到数据库。" actions={<>
      <button className="secondary-button" type="button" onClick={() => void app.importScript().catch((error: unknown) => app.notify(error instanceof Error ? error.message : '导入剧本失败'))}><Upload size={15} /> 导入剧本</button>
      <button className="primary-button" type="button" disabled={saving} onClick={() => void addScript()} data-testid="add-script"><Plus size={15} /> 新建剧本</button>
    </>} />
    <div className="document-layout">
      <aside>{scripts.map((script) => <button type="button" disabled={saving} className={script.id === selected?.id ? 'active' : ''} key={script.id} onClick={() => setSelectedId(script.id)}><FileAudio size={15} /><span>{script.name}</span></button>)}</aside>
      {selected ? <main className="document-editor">
        <div className="document-title"><input aria-label="剧本名称" disabled={saving} value={name} onChange={(event) => setName(event.target.value)} /><div>
          <button className="secondary-button" type="button" disabled={saving} onClick={() => void saveScript()}><Save size={15} /> 保存文件</button>
          <button className="secondary-button" type="button" disabled={saving} onClick={() => void applyToSegments()}><Sparkles size={15} /> 应用到分镜</button>
          <button className="secondary-button danger" type="button" disabled={saving} onClick={() => void deleteScript()}><Trash2 size={15} /> 删除</button>
        </div></div>
        <span className="document-path">{selected.path || '数据库草稿 · 尚未创建文件'}</span>
        <textarea aria-label="剧本内容" disabled={saving} value={content} onChange={(event) => setContent(event.target.value)} />
      </main> : <div className="empty-state"><FileAudio size={28} /><h3>还没有剧本</h3><p>新建或导入一个剧本开始。</p></div>}
    </div>
  </div>;
}
