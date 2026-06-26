import { Plus, Trash2 } from 'lucide-react';
import { useWorkbench } from '../../state/WorkbenchContext';
import { remapDeletedRole, roleDeletionFallback } from '../library-utils';
import { PageHeader } from '../shared';

export function RolesView() {
  const app = useWorkbench();
  const deleteRole = (roleId: string) => app.update((draft) => {
    const fallback = roleDeletionFallback(draft.roles, draft.activeProjectId, roleId);
    if (!fallback) return;
    remapDeletedRole(draft.segments, roleId, fallback);
    draft.roles = draft.roles.filter((role) => role.id !== roleId);
  });
  return <div className="library-page"><PageHeader title="角色库" description="角色保存在本地数据库，可独立修改名称、说明与绑定音色。" actions={<button className="primary-button" type="button" onClick={app.addRole} data-testid="add-role"><Plus size={15} /> 新建角色</button>} />{app.projectRoles.length ? <section className="role-editor-grid">{app.projectRoles.map((role) => <article key={role.id}><img src={role.avatar} alt="" /><label><span>角色名称</span><input value={role.name} onChange={(event) => app.update((draft) => { const target = draft.roles.find((item) => item.id === role.id); if (target) target.name = event.target.value; })} /></label><label><span>角色说明</span><input value={role.description} onChange={(event) => app.update((draft) => { const target = draft.roles.find((item) => item.id === role.id); if (target) target.description = event.target.value; })} /></label><label><span>绑定音色</span><select value={role.voiceId} onChange={(event) => app.update((draft) => { const target = draft.roles.find((item) => item.id === role.id); if (target) target.voiceId = event.target.value; })}>{app.snapshot.voices.map((voice) => <option value={voice.id} key={voice.id}>{voice.name}</option>)}</select></label><label className="color-field"><span>轨道颜色</span><input type="color" value={role.color} onChange={(event) => app.update((draft) => { const target = draft.roles.find((item) => item.id === role.id); if (target) target.color = event.target.value; })} /></label><button className="secondary-button danger" type="button" disabled={app.projectRoles.length <= 1} onClick={() => deleteRole(role.id)}><Trash2 size={14} /> 删除角色</button></article>)}</section> : <div className="empty-state"><h3>还没有角色</h3><p>新建角色后即可绑定音色。</p></div>}</div>;
}
