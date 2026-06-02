/**
 * HistoryPanel — Right sidebar showing generation history
 */
import React, { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, ScrollShadow, Tooltip } from '@heroui/react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  History,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useStore } from '../store';
import type { HistoryEntry } from '../store/HistoryStore';

interface HistoryPanelProps {
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const HistoryPanel: React.FC<HistoryPanelProps> = observer(({
  collapsed = false,
  onToggleCollapsed,
}) => {
  const store = useStore();
  const { historyStore, playgroundStore } = store;
  const [playingId, setPlayingId] = useState<string | null>(null);

  const handlePlay = (entry: HistoryEntry): void => {
    if (!entry.audioPath) return;
    setPlayingId(entry.id);
  };

  const handleReuse = (entry: HistoryEntry): void => {
    playgroundStore.loadFromHistory(entry);
    store.setActivePage('voices');
    store.showToast('Parameters loaded from history');
  };

  const handleExport = async (entry: HistoryEntry): Promise<void> => {
    if (!entry.audioPath) return;
    const dir = await window.api.pickExportDir();
    if (dir) {
      await window.api.exportAudio(entry.audioPath, dir);
      store.showToast('Audio exported');
    }
  };

  if (collapsed) {
    return (
      <div className="flex h-full flex-col items-center gap-3 px-2 py-4 no-drag-region">
        <Tooltip>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="secondary"
              onPress={onToggleCollapsed}
              aria-label="Expand history sidebar"
            >
              <ChevronLeft size={16} />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Expand history</Tooltip.Content>
        </Tooltip>

        <div className="h-px w-8 bg-separator" />

        <Chip size="sm" variant="soft" className="px-2">
          {historyStore.entries.length}
        </Chip>

        <ScrollShadow className="w-full flex-1">
          <div className="flex flex-col items-center gap-2 py-1">
            {historyStore.entries.slice(0, 18).map((entry) => (
              <Tooltip key={entry.id}>
                <Tooltip.Trigger>
                  <Button
                    isIconOnly
                    size="sm"
                    variant={entry.status === 'completed' ? 'ghost' : 'secondary'}
                    onPress={() => handleReuse(entry)}
                    aria-label="Reuse history entry"
                  >
                    <History size={15} />
                  </Button>
                </Tooltip.Trigger>
                <Tooltip.Content>{entry.text.slice(0, 80)}</Tooltip.Content>
              </Tooltip>
            ))}
          </div>
        </ScrollShadow>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-linear-to-b from-surface to-surface-secondary/40">
      <div className="px-4 pt-12 pb-3 border-b border-separator/80 drag-region">
        <Card variant="transparent" className="gap-3 p-0 no-drag-region">
          <Card.Header className="flex-row items-start justify-between p-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <History size={16} className="text-accent" />
                <Card.Title className="text-sm">History</Card.Title>
                <Chip size="sm" variant="soft" color="default" className="h-5 text-[11px]">
                  {historyStore.entries.length}
                </Chip>
              </div>
              <Card.Description className="mt-1 text-xs">
                Recent generations and quick reuse actions.
              </Card.Description>
            </div>
            {onToggleCollapsed && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={onToggleCollapsed}
                aria-label="Collapse history sidebar"
              >
                <ChevronRight size={15} />
              </Button>
            )}
          </Card.Header>
        </Card>
      </div>

      <ScrollShadow className="flex-1 p-2">
        <div className="space-y-2 pb-3">
          {historyStore.entries.map((entry) => (
            <Card
              key={entry.id}
              variant="secondary"
              className="gap-2 p-3 transition-all hover:-translate-y-0.5 hover:shadow-md"
            >
              <Card.Header className="flex-row items-center gap-2 p-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    entry.status === 'completed'
                      ? 'bg-success'
                      : entry.status === 'failed'
                        ? 'bg-danger'
                        : 'bg-warning animate-pulse'
                  }`}
                />
                <span className="text-xs text-muted">{formatTime(entry.createdAt)}</span>
                {entry.voiceId && (
                  <Chip size="sm" variant="soft" className="text-[10px] h-4">
                    {entry.voiceId}
                  </Chip>
                )}
              </Card.Header>

              <Card.Content className="p-0">
                <p className="text-xs text-foreground/70 line-clamp-2">{entry.text}</p>
              </Card.Content>

              {playingId === entry.id && entry.audioPath && (
                <audio
                  className="w-full"
                  controls
                  autoPlay
                  src={`app-audio://${entry.audioPath}`}
                  onEnded={() => setPlayingId(null)}
                />
              )}

              {entry.error && (
                <p className="text-xs text-danger">{entry.error}</p>
              )}

              <Card.Footer className="flex items-center gap-1 p-0">
                {entry.status === 'completed' && entry.audioPath && (
                  <Tooltip>
                    <Tooltip.Trigger>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        className="w-7 h-7 min-w-7"
                        onPress={() => handlePlay(entry)}
                      >
                        <Play size={12} />
                      </Button>
                    </Tooltip.Trigger>
                    <Tooltip.Content>Play</Tooltip.Content>
                  </Tooltip>
                )}
                <Tooltip>
                  <Tooltip.Trigger>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7"
                      onPress={() => handleReuse(entry)}
                    >
                      <RotateCcw size={12} />
                    </Button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>Reuse params</Tooltip.Content>
                </Tooltip>
                {entry.status === 'completed' && entry.audioPath && (
                  <Tooltip>
                    <Tooltip.Trigger>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        className="w-7 h-7 min-w-7"
                        onPress={() => handleExport(entry)}
                      >
                        <ExternalLink size={12} />
                      </Button>
                    </Tooltip.Trigger>
                    <Tooltip.Content>Export</Tooltip.Content>
                  </Tooltip>
                )}
                <Tooltip>
                  <Tooltip.Trigger>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7 text-danger"
                      onPress={() => historyStore.removeEntry(entry.id)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>Delete</Tooltip.Content>
                </Tooltip>
              </Card.Footer>
            </Card>
          ))}

          {historyStore.entries.length === 0 && (
            <Card variant="transparent" className="m-2 p-8 text-center">
              <Card.Title className="text-sm">No history yet</Card.Title>
              <Card.Description className="text-xs">Generate audio to see it here.</Card.Description>
            </Card>
          )}
        </div>
      </ScrollShadow>
    </div>
  );
});

function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export default HistoryPanel;
