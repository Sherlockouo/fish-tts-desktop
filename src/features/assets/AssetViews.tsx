import { FileAudio, FolderOpen, HardDrive, ListPlus, Trash2, Upload, WandSparkles } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { bridge } from '../../lib/bridge';
import { useWorkbench } from '../../state/WorkbenchContext';
import type { MediaAsset } from '../../types';
import { assetStorageTarget, projectAssets } from '../library-utils';
import { PageHeader } from '../shared';
import { placeMediaOnTimeline } from '../timeline/operations';

export function MediaView() {
  const app = useWorkbench();
  const assets = projectAssets(app.snapshot.media, app.activeProject.id, false);
  return <div className="library-page">
    <PageHeader title="素材库" description="导入本地音频，用作配乐、环境声、参考音频或后期处理输入。" actions={<button className="primary-button" type="button" onClick={() => void app.importAudio().catch((error: unknown) => app.notify(error instanceof Error ? error.message : '导入素材失败'))} data-testid="import-audio"><Upload size={16} /> 导入音频</button>} />
    <section className="media-summary">
      <article><FolderOpen size={20} /><div><b>{assets.length}</b><span>项目素材</span></div></article>
      <article><HardDrive size={20} /><div><b>{(assets.reduce((sum, asset) => sum + asset.size, 0) / 1_000_000).toFixed(1)} MB</b><span>本地占用</span></div></article>
      <article><WandSparkles size={20} /><div><b>{app.snapshot.processing.preset}</b><span>默认后期预设</span></div></article>
    </section>
    <AssetTable assets={assets} />
  </div>;
}

export function EffectsView() {
  const app = useWorkbench();
  const assets = projectAssets(app.snapshot.media, app.activeProject.id, true);
  return <div className="library-page"><PageHeader title="音效库" description="音效文件复制到固定 effects 目录，时间线位置和增益写入数据库。" actions={<button className="primary-button" type="button" onClick={() => void app.importMedia('effect').catch((error: unknown) => app.notify(error instanceof Error ? error.message : '导入音效失败'))} data-testid="import-effect"><Upload size={16} /> 导入音效</button>} /><AssetTable assets={assets} /></div>;
}

function AssetTable({ assets }: { assets: MediaAsset[] }) {
  const app = useWorkbench();
  const [busyId, setBusyId] = useState('');
  const setDragData = (event: DragEvent<HTMLElement>, asset: MediaAsset) => {
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('application/x-fish-media-id', asset.id);
    event.dataTransfer.setData('text/plain', `fish-media:${asset.id}`);
  };

  const changeKind = async (asset: MediaAsset, kind: MediaAsset['kind']) => {
    if (kind === asset.kind) return;
    setBusyId(asset.id);
    try {
      const from = assetStorageTarget(asset.kind);
      const to = assetStorageTarget(kind);
      const moved = asset.path && from !== to ? await bridge.moveWorkspaceFile({ path: asset.path, to }) : { path: asset.path, url: asset.audioUrl };
      app.update((draft) => {
        for (const target of draft.media.filter((item) => item.id === asset.id || item.sourceAssetId === asset.id)) Object.assign(target, { kind, path: moved.path, audioUrl: moved.url ?? target.audioUrl, visibleOnTimeline: target.sourceAssetId ? target.visibleOnTimeline : false });
      });
      app.notify(from === to ? '素材类型已更新' : '素材文件已迁移');
    } catch (error) { app.notify(error instanceof Error ? error.message : '迁移素材失败'); }
    finally { setBusyId(''); }
  };

  const remove = async (asset: MediaAsset) => {
    setBusyId(asset.id);
    try {
      if (asset.path && asset.kind !== 'output') await bridge.deleteWorkspaceFile(asset.path);
      app.update((draft) => { draft.media = draft.media.filter((item) => item.id !== asset.id && item.sourceAssetId !== asset.id); });
      app.notify(asset.kind === 'output' ? '导出记录已移除' : '素材及本地文件已删除');
    } catch (error) { app.notify(error instanceof Error ? error.message : '删除素材失败'); }
    finally { setBusyId(''); }
  };
  const addToTimeline = (asset: MediaAsset) => {
    if (asset.locked || !['music', 'effect'].includes(asset.kind)) { app.notify('这个素材不能加入时间线'); return; }
    const createdId = `media-${crypto.randomUUID()}`;
    app.update((draft) => {
      placeMediaOnTimeline(draft, asset.id, app.playheadMs, () => createdId);
    });
    app.notify('素材已加入播放头位置，回到时间线可查看');
  };

  return <section className="asset-table">
    <div className="asset-head"><span>文件</span><span>类型</span><span>增益</span><span>大小</span><span>固定目录</span><span /></div>
    {assets.map((asset) => <div className="asset-row" key={asset.id} draggable={asset.kind === 'music' || asset.kind === 'effect'} onDragStart={(event) => setDragData(event, asset)}>
      <span><FileAudio size={17} /><AssetNameInput asset={asset} setBusy={setBusyId} /></span>
      <select aria-label={`${asset.name} 类型`} disabled={busyId === asset.id} value={asset.kind} onChange={(event) => void changeKind(asset, event.target.value as MediaAsset['kind'])}><option value="music">音乐</option><option value="effect">音效</option><option value="reference">参考音频</option><option value="output">成品</option></select>
      <label className="asset-gain"><input type="range" min="0" max="1.5" step="0.05" value={asset.gain} onChange={(event) => app.update((draft) => { const target = draft.media.find((item) => item.id === asset.id); if (target) target.gain = Number(event.target.value); })} /><span>{asset.gain.toFixed(2)}</span></label>
      <span>{asset.size ? `${(asset.size / 1_000_000).toFixed(1)} MB` : '—'}</span>
      <span title={asset.path}>{asset.path || '示例素材'}</span>
      <span className="asset-actions">
        {asset.kind === 'music' || asset.kind === 'effect' ? <button type="button" draggable disabled={busyId === asset.id} aria-label={`加入时间线 ${asset.name}`} title="点击加入播放头，或拖到时间线" onDragStart={(event) => setDragData(event, asset)} onClick={() => addToTimeline(asset)}><ListPlus size={15} /></button> : null}
        <button type="button" disabled={busyId === asset.id} aria-label={`删除 ${asset.name}`} onClick={() => void remove(asset)}><Trash2 size={15} /></button>
      </span>
    </div>)}
    {assets.length === 0 ? <div className="empty-state"><FileAudio size={28} /><h3>还没有素材</h3><p>导入音频后会复制到固定工作区目录。</p></div> : null}
  </section>;
}

function AssetNameInput({ asset, setBusy }: { asset: MediaAsset; setBusy: (id: string) => void }) {
  const app = useWorkbench();
  const [name, setName] = useState(asset.name);
  useEffect(() => setName(asset.name), [asset.name]);

  const save = async () => {
    const requested = name.trim();
    if (requested === asset.name) return;
    if (!requested) { setName(asset.name); app.notify('素材名称不能为空'); return; }
    setBusy(asset.id);
    try {
      const moved = asset.path && asset.kind !== 'output'
        ? await bridge.moveWorkspaceFile({ path: asset.path, to: assetStorageTarget(asset.kind), name: requested })
        : { path: asset.path, url: asset.audioUrl };
      const storedName = asset.kind !== 'output' && moved.path && !moved.path.startsWith('browser-file:') ? moved.path.split(/[\\/]/).at(-1) ?? requested : requested;
      app.update((draft) => {
        for (const target of draft.media.filter((item) => item.id === asset.id || item.sourceAssetId === asset.id)) Object.assign(target, { name: target.sourceAssetId ? storedName : storedName, path: moved.path, audioUrl: moved.url ?? target.audioUrl });
      });
      setName(storedName);
      app.notify('素材文件已重命名');
    } catch (error) {
      setName(asset.name);
      app.notify(error instanceof Error ? error.message : '重命名素材失败');
    } finally { setBusy(''); }
  };

  return <input aria-label={`${asset.name} 名称`} value={name} onChange={(event) => setName(event.target.value)} onBlur={() => void save()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}
