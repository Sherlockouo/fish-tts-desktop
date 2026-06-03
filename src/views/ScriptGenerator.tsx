/**
 * ScriptGenerator — DeepSeek-assisted script breakdown for timeline dubbing.
 */
import React, { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, TextArea } from '@heroui/react';
import { ArrowDown, ChevronDown, FileText, ListChecks, Plus, Sparkles, Trash2, Users } from 'lucide-react';
import { useStore } from '../store';
import TimelineComposer from './TimelineComposer';

const ScriptGenerator: React.FC = observer(() => {
  const store = useStore();
  const { scriptStore, settingsStore, voiceStore } = store;
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const historyMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isHistoryOpen) return;
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && historyMenuRef.current?.contains(target)) return;
      setIsHistoryOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setIsHistoryOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isHistoryOpen]);

  return (
    <div className="flex h-full flex-col bg-background/70">
      <header className="border-b border-separator/70 bg-background/50 px-6 pb-5 pt-10 drag-region">
        <div className="no-drag-region flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground">剧本生成 + Timeline</h2>
            <p className="mt-1 text-sm text-muted">从原文生成配音剧本，配置角色音色后导入 Timeline 编排导出。</p>
          </div>
          <div className="relative flex items-center gap-2">
            <Button variant="secondary" onPress={() => store.setActivePage('settings')}>
              DeepSeek 设置
            </Button>
            <Button
              variant="secondary"
              onPress={() => setIsHistoryOpen((value) => !value)}
              aria-expanded={isHistoryOpen}
              aria-haspopup="menu"
            >
              <FileText size={15} />
              历史
              <ChevronDown size={14} />
            </Button>
            {isHistoryOpen && (
              <div ref={historyMenuRef} className="absolute right-0 top-full z-30 mt-2 w-[min(360px,calc(100vw-3rem))] rounded-3xl border border-border/80 bg-surface/95 p-3 shadow-2xl backdrop-blur" role="menu">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-foreground">剧本历史</div>
                    <div className="text-xs text-muted">自动保存，刷新后可继续编辑。</div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      scriptStore.newDraft();
                      setIsHistoryOpen(false);
                    }}
                  >
                    <Plus size={14} />
                    新建
                  </Button>
                </div>
                <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
                  {scriptStore.history.map((entry) => (
                    <div
                      key={entry.id}
                      className={[
                        'rounded-2xl border bg-background/70 p-3 transition-colors hover:border-accent/60',
                        scriptStore.currentDraftId === entry.id ? 'border-accent/70' : 'border-border',
                      ].join(' ')}
                    >
                      <div className="flex items-start gap-2">
                        <FileText className="mt-0.5 shrink-0 text-muted" size={15} />
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => {
                            scriptStore.loadHistory(entry.id);
                            setIsHistoryOpen(false);
                          }}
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
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="grid gap-5 xl:grid-cols-[minmax(360px,460px)_minmax(0,1fr)]">
          <div className="col-span-2 space-y-4 ">
            <Card variant="secondary" className="gap-5 overflow-hidden p-5 tts-soft-card">
              <Card.Header className="p-0">
                <div className="flex items-start gap-3">
                  <div className="rounded-2xl bg-accent-soft px-3 py-2 text-xs font-bold text-accent">01</div>
                  <div>
                    <Card.Title className="text-lg">AI 原文转剧本</Card.Title>
                    <Card.Description className="mt-1 text-sm">
                      粘贴小说片段、旁白或对白，AI 会拆成角色和可配音台词。
                    </Card.Description>
                  </div>
                </div>
              </Card.Header>
              <Card.Content className="gap-3 p-0">
                <TextArea
                  variant="secondary"
                  rows={12}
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
                <div className="flex flex-wrap items-center gap-2 justify-center ">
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
                </div>
              </Card.Footer>
            </Card>
          </div>

          <div className="space-y-4">
          <Card variant="secondary" className="gap-4 p-5 tts-soft-card h-full ">
            <Card.Header className="items-center justify-between p-0">
              <div className="flex items-start gap-3">
                <div className="rounded-2xl bg-accent-soft px-3 py-2 text-xs font-bold text-accent">02</div>
                <div>
                  <div className="flex items-center gap-2">
                    <Users size={18} className="text-accent" />
                    <Card.Title className="text-lg">角色与音色</Card.Title>
                  </div>
                  <Card.Description className="mt-1 text-sm">先确认人物、旁白和默认音色，再进入台词编辑。</Card.Description>
                </div>
              </div>
              <Chip size="sm" variant="soft">{scriptStore.roles.length}</Chip>
            </Card.Header>
            <Card.Content className="grid max-h-full gap-3 overflow-y-auto p-0 pr-1 md:grid-cols-2">
              {scriptStore.roles.map((role) => (
                <div key={role.name} className="space-y-3 rounded-3xl border border-border bg-surface/90 p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-base font-bold">{role.name}</span>
                    <Chip size="sm" variant="soft">{role.type === 'narrator' ? '旁白' : '人物'}</Chip>
                  </div>
                  <p className="line-clamp-2 text-sm leading-6 text-muted">{role.description || '暂无描述'}</p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select
                      className="min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                      value={role.voiceId ?? ''}
                      disabled={scriptStore.isGenerating}
                      aria-label={`${role.name} 默认音色`}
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
                <div className="col-span-full rounded-3xl border border-dashed border-border bg-background/50 p-8 text-center">
                  <Users className="mx-auto mb-3 text-muted" size={24} />
                  <p className="text-sm font-semibold text-foreground">还没有角色</p>
                  <p className="mt-1 text-sm text-muted">生成后会在这里显示人物、旁白和音色配置。</p>
                </div>
              )}
            </Card.Content>
          </Card>
          </div>
          <div className="space-y-4">
          <Card variant="secondary" className="gap-4 p-5 tts-soft-card">
            <Card.Header className="items-center justify-between p-0">
              <div className="flex items-start gap-3">
                <div className="rounded-2xl bg-accent-soft px-3 py-2 text-xs font-bold text-accent">03</div>
                <div>
                  <div className="flex items-center gap-2">
                    <ListChecks size={18} className="text-accent" />
                    <Card.Title className="text-lg">台词列表</Card.Title>
                  </div>
                  <Card.Description className="mt-1 text-sm">检查角色、文本和音色，确认后导入 Timeline。</Card.Description>
                </div>
              </div>
              
            </Card.Header>
            <Card.Content className="max-h-[480px] gap-3 overflow-y-auto p-0 pr-1">
              {scriptStore.lines.map((line, index) => (
                <div key={line.id} className="rounded-3xl border border-border bg-surface/90 p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="text-xs font-bold tabular-nums text-muted">LINE {String(index + 1).padStart(2, '0')}</div>
                    <select
                      className="max-w-[180px] rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold outline-none focus:border-accent"
                      value={line.role}
                      disabled={scriptStore.isGenerating}
                      aria-label={`第 ${index + 1} 行角色`}
                      onChange={(event) => scriptStore.updateLineRole(line.id, event.target.value)}
                    >
                      {scriptStore.roles.map((role) => (
                        <option key={role.name} value={role.name}>{role.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_200px]">
                  <textarea
                    className="min-h-20 resize-y rounded-2xl border border-border bg-background px-4 py-3 text-sm leading-6 outline-none focus:border-accent"
                    value={line.text}
                    disabled={scriptStore.isGenerating}
                    onChange={(event) => scriptStore.updateLineText(line.id, event.target.value)}
                    aria-label={`Script line ${index + 1}`}
                  />
                  <select
                    className="rounded-2xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
                    value={line.voiceId ?? ''}
                    disabled={scriptStore.isGenerating}
                    aria-label={`第 ${index + 1} 行音色`}
                    onChange={(event) => scriptStore.updateLineVoice(line.id, event.target.value)}
                  >
                    <option value="">默认音色</option>
                    {voiceStore.voices.map((voice) => (
                      <option key={voice.id} value={voice.id}>{voice.id}</option>
                    ))}
                  </select>
                  </div>
                  <div className="mt-3 space-y-1">
                    <label className="text-xs font-medium text-muted" htmlFor={`line-emotion-${line.id}`}>
                      Emotion / 语气
                    </label>
                    <input
                      id={`line-emotion-${line.id}`}
                      className="w-full rounded-2xl border border-border bg-background px-4 py-2 text-sm outline-none focus:border-accent"
                      value={line.emotion ?? ''}
                      disabled={scriptStore.isGenerating}
                      placeholder="例如：whisper, laughing tone；也可以写进台词：[whisper] ..."
                      onChange={(event) => scriptStore.updateLineEmotion(line.id, event.target.value)}
                    />
                  </div>
                </div>
              ))}
              {scriptStore.lines.length === 0 && (
                <div className="rounded-3xl border border-dashed border-border bg-background/50 p-10 text-center">
                  <ListChecks className="mx-auto mb-3 text-muted" size={26} />
                  <p className="text-sm font-semibold text-foreground">暂无台词</p>
                  <p className="mt-1 text-sm text-muted">输入原文后点击生成，台词会在这里按顺序展示。</p>
                </div>
              )}
            </Card.Content>
            <Card.Footer className="flex-col items-stretch gap-2 p-0">
              <div className="flex flex-wrap items-center gap-2 justify-center">

            <Button
                size="sm"
                variant="primary"
                onPress={() => scriptStore.importToTimeline()}
                isDisabled={scriptStore.lines.length === 0}
                >
                导入 Timeline
                <ArrowDown size={14} />
              </Button>
                </div>
            </Card.Footer>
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
