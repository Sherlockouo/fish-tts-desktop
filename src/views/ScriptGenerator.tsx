/**
 * ScriptGenerator — DeepSeek-assisted script breakdown for timeline dubbing.
 */
import React from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, TextArea } from '@heroui/react';
import { ArrowRight, FileText, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import TimelineComposer from './TimelineComposer';

const ScriptGenerator: React.FC = observer(() => {
  const store = useStore();
  const { scriptStore, settingsStore, voiceStore } = store;

  return (
    <div className="flex h-full flex-col bg-background/70">
      <header className="border-b border-separator/70 bg-background/50 px-6 pb-4 pt-10 drag-region">
        <div className="no-drag-region flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-foreground">剧本生成 + Timeline</h2>
            <p className="text-xs text-muted">从原文生成配音剧本，配置角色音色后导入 Timeline 编排导出。</p>
          </div>
          <Button
            variant="secondary"
            onPress={() => store.setActivePage('settings')}
          >
            DeepSeek 设置
          </Button>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card variant="secondary" className="gap-4 p-4 tts-soft-card">
              <Card.Header className="p-0">
                <Card.Title className="text-base">AI 原文转剧本</Card.Title>
                <Card.Description className="text-xs">
                  粘贴小说片段、旁白或对白，AI 会生成结构化配音脚本。
                </Card.Description>
              </Card.Header>
              <Card.Content className="gap-3 p-0">
                <TextArea
                  variant="secondary"
                  rows={10}
                  placeholder="粘贴一段需要配音的文字..."
                  value={scriptStore.sourceText}
                  onChange={(event) => scriptStore.setSourceText(event.target.value)}
                />
                <div className="space-y-1 flex flex-col">
                  <label className="text-xs text-muted">风格要求</label>
                  <TextArea
                    variant="secondary"
                    rows={3}
                    value={scriptStore.style}
                    onChange={(event) => scriptStore.setStyle(event.target.value)}
                  />
                </div>
              </Card.Content>
              <Card.Footer className="flex-col items-stretch gap-2 p-0">
                <Button
                  variant="primary"
                  onPress={() => scriptStore.generate()}
                  isDisabled={!scriptStore.canGenerate || !settingsStore.hasDeepSeekKey}
                >
                  <Sparkles size={16} />
                  {scriptStore.isGenerating ? '生成中...' : '生成角色和台词'}
                </Button>
                {!settingsStore.hasDeepSeekKey && (
                  <p className="text-xs text-danger">先到设置页配置 DeepSeek API Key。</p>
                )}
                {scriptStore.error && (
                  <Chip color="danger" size="sm" variant="soft">
                    {scriptStore.error}
                  </Chip>
                )}
              </Card.Footer>
            </Card>

            <Card variant="secondary" className="gap-3 p-4 tts-soft-card">
              <Card.Header className="items-center justify-between p-0">
                <div>
                  <Card.Title className="text-base">剧本历史</Card.Title>
                  <Card.Description className="text-xs">自动保存，刷新后可继续编辑。</Card.Description>
                </div>
                <Button size="sm" variant="ghost" onPress={() => scriptStore.newDraft()}>
                  <Plus size={14} />
                  新建
                </Button>
              </Card.Header>
              <Card.Content className="max-h-[260px] gap-2 overflow-y-auto p-0 pr-1">
                {scriptStore.history.map((entry) => (
                  <div
                    key={entry.id}
                    className={[
                      'rounded-2xl border bg-surface p-3 transition-colors',
                      scriptStore.currentDraftId === entry.id ? 'border-accent/70' : 'border-border',
                    ].join(' ')}
                  >
                    <div className="flex items-start gap-2">
                      <FileText className="mt-0.5 shrink-0 text-muted" size={15} />
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => scriptStore.loadHistory(entry.id)}
                      >
                        <div className="truncate text-sm font-semibold text-foreground">{entry.title}</div>
                        <div className="mt-1 text-xs text-muted">
                          {entry.lines.length} 句 · {formatHistoryTime(entry.updatedAt)}
                        </div>
                      </button>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        onPress={() => scriptStore.removeHistory(entry.id)}
                        aria-label={`删除剧本 ${entry.title}`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
                {scriptStore.history.length === 0 && (
                  <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted">
                    还没有剧本历史。输入原文或生成后会自动保存。
                  </p>
                )}
              </Card.Content>
            </Card>
          </div>

          <div className="space-y-4">
          <Card variant="secondary" className="gap-3 p-4 tts-soft-card">
            <Card.Header className="items-center justify-between p-0">
              <div>
                <Card.Title className="text-base">角色</Card.Title>
                <Card.Description className="text-xs">人物和旁白会作为台词归属。</Card.Description>
              </div>
              <Chip size="sm" variant="soft">{scriptStore.roles.length}</Chip>
            </Card.Header>
            <Card.Content className="grid max-h-[260px] gap-2 overflow-y-auto p-0 pr-1 md:grid-cols-2">
              {scriptStore.roles.map((role) => (
                <div key={role.name} className="space-y-2 rounded-2xl border border-border bg-surface px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{role.name}</span>
                    <Chip size="sm" variant="soft">{role.type === 'narrator' ? '旁白' : '人物'}</Chip>
                  </div>
                  <p className="mt-1 text-xs text-muted">{role.description || '暂无描述'}</p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select
                      className="min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                      value={role.voiceId ?? ''}
                      disabled={scriptStore.isGenerating}
                      onChange={(event) => scriptStore.updateRoleVoice(role.name, event.target.value)}
                    >
                      <option value="">默认音色</option>
                      {voiceStore.voices.map((voice) => (
                        <option key={voice.id} value={voice.id}>{voice.id}</option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => scriptStore.applyRoleVoice(role.name)}
                      isDisabled={scriptStore.isGenerating}
                    >
                      应用
                    </Button>
                  </div>
                </div>
              ))}
              {scriptStore.roles.length === 0 && (
                <p className="text-sm text-muted">生成后会在这里显示角色。</p>
              )}
            </Card.Content>
          </Card>

          <Card variant="secondary" className="gap-3 p-4 tts-soft-card">
            <Card.Header className="items-center justify-between p-0">
              <div>
                <Card.Title className="text-base">台词列表</Card.Title>
                <Card.Description className="text-xs">确认后可一键导入 Timeline。</Card.Description>
              </div>
              <Button
                size="sm"
                variant="primary"
                onPress={() => scriptStore.importToTimeline()}
                isDisabled={scriptStore.lines.length === 0}
              >
                导入 Timeline
                <ArrowRight size={14} />
              </Button>
            </Card.Header>
            <Card.Content className="max-h-[460px] gap-2 overflow-y-auto p-0 pr-1">
              {scriptStore.lines.map((line, index) => (
                <div key={line.id} className="grid gap-2 rounded-2xl border border-border bg-surface p-3 lg:grid-cols-[160px_minmax(0,1fr)_180px]">
                  <select
                    className="rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                    value={line.role}
                    disabled={scriptStore.isGenerating}
                    onChange={(event) => scriptStore.updateLineRole(line.id, event.target.value)}
                  >
                    {scriptStore.roles.map((role) => (
                      <option key={role.name} value={role.name}>{role.name}</option>
                    ))}
                  </select>
                  <textarea
                    className="min-h-16 resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                    value={line.text}
                    disabled={scriptStore.isGenerating}
                    onChange={(event) => scriptStore.updateLineText(line.id, event.target.value)}
                    aria-label={`Script line ${index + 1}`}
                  />
                  <select
                    className="rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                    value={line.voiceId ?? ''}
                    disabled={scriptStore.isGenerating}
                    onChange={(event) => scriptStore.updateLineVoice(line.id, event.target.value)}
                  >
                    <option value="">默认音色</option>
                    {voiceStore.voices.map((voice) => (
                      <option key={voice.id} value={voice.id}>{voice.id}</option>
                    ))}
                  </select>
                  {line.emotion && (
                    <div className="lg:col-start-2 text-xs text-muted">语气：{line.emotion}</div>
                  )}
                </div>
              ))}
              {scriptStore.lines.length === 0 && (
                <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted">
                  暂无台词。输入原文后点击生成。
                </p>
              )}
            </Card.Content>
          </Card>
          </div>
        </div>

        <TimelineComposer />
      </div>
    </div>
  );
});

function formatHistoryTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default ScriptGenerator;
