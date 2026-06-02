/**
 * VoicePanel — Voice library CRUD in left sidebar
 */
import React, { useState, useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, Input, ScrollShadow, Switch, Tooltip } from '@heroui/react';
import {
  ChevronLeft,
  ChevronRight,
  Mic2,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStore } from '../store';

interface VoicePanelProps {
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const VoicePanel: React.FC<VoicePanelProps> = observer(({ collapsed = false, onToggleCollapsed }) => {
  const store = useStore();
  const { voiceStore } = store;
  const [showAddForm, setShowAddForm] = useState(false);
  const [newId, setNewId] = useState('');
  const [newText, setNewText] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const handleAdd = async (): Promise<void> => {
    if (!newId.trim() || !selectedFile) {
      store.showToast('Please provide ID and audio file');
      return;
    }
    try {
      await voiceStore.add(newId.trim(), selectedFile, newText.trim());
      setShowAddForm(false);
      setNewId('');
      setNewText('');
      setSelectedFile(null);
      store.showToast('Voice added successfully');
    } catch {
      store.showToast('Failed to add voice');
    }
  };

  const handleDelete = async (id: string): Promise<void> => {
    if (!confirm(`Delete voice "${id}"?`)) return;
    try {
      await voiceStore.remove(id);
      store.showToast(`Voice "${id}" deleted`);
    } catch {
      store.showToast('Failed to delete voice');
    }
  };

  const handleRename = async (oldId: string): Promise<void> => {
    if (!renameValue.trim() || renameValue.trim() === oldId) {
      setRenamingId(null);
      return;
    }
    try {
      await voiceStore.rename(oldId, renameValue.trim());
      setRenamingId(null);
      store.showToast(`Voice renamed to "${renameValue.trim()}"`);
    } catch {
      store.showToast('Failed to rename voice');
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
              aria-label="Expand voice sidebar"
            >
              <ChevronRight size={16} />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Expand voices</Tooltip.Content>
        </Tooltip>

        <div className="h-px w-8 bg-separator" />

        <Tooltip>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => voiceStore.fetchFromServer()}
              aria-label="Refresh voices"
            >
              <RefreshCw size={15} />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Refresh voices</Tooltip.Content>
        </Tooltip>

        <ScrollShadow className="flex-1 w-full">
          <div className="flex flex-col items-center gap-2 py-1">
            {voiceStore.voices.map((voice) => (
              <Tooltip key={voice.id}>
                <Tooltip.Trigger>
                  <Button
                    isIconOnly
                    size="sm"
                    variant={store.playgroundStore.voiceId === voice.id ? 'primary' : 'ghost'}
                    onPress={() => { store.playgroundStore.voiceId = voice.id; }}
                    aria-label={`Select voice ${voice.id}`}
                  >
                    <Mic2 size={15} />
                  </Button>
                </Tooltip.Trigger>
                <Tooltip.Content>{voice.id}</Tooltip.Content>
              </Tooltip>
            ))}
          </div>
        </ScrollShadow>

        <Tooltip>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => store.toggleTheme()}
              aria-label="Toggle theme"
            >
              {store.theme === 'light' ? <Sun size={15} /> : <Moon size={15} />}
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Toggle theme</Tooltip.Content>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-linear-to-b from-surface to-surface-secondary/40">
      {/* Header */}
      <div className="pt-12 px-4 pb-3 drag-region">
        <Card variant="transparent" className="gap-3 p-0 no-drag-region">
          <Card.Header className="flex-row items-start justify-between p-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Mic2 size={16} className="text-accent" />
                <Card.Title className="text-sm">Voices</Card.Title>
                <Chip size="sm" variant="soft" className="h-5 text-[11px]">
                  {voiceStore.voices.length}
                </Chip>
              </div>
              <Card.Description className="mt-1 text-xs">
                Select a reference voice for generation.
              </Card.Description>
            </div>
            <div className="flex items-center gap-1">
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={() => voiceStore.fetchFromServer()}
                aria-label="Refresh from server"
              >
                <RefreshCw size={14} />
              </Button>
              {onToggleCollapsed && (
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  onPress={onToggleCollapsed}
                  aria-label="Collapse voice sidebar"
                >
                  <ChevronLeft size={15} />
                </Button>
              )}
            </div>
          </Card.Header>
        </Card>
      </div>

      <div className="px-3 pb-3 no-drag-region">
        <Card variant="secondary" className="gap-2 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Active voice</span>
            <Chip size="sm" variant="soft" color={store.playgroundStore.voiceId ? 'accent' : 'default'}>
              {store.playgroundStore.voiceId || 'Default'}
            </Chip>
          </div>
        </Card>
      </div>

      {/* Voice list */}
      <ScrollShadow className="flex-1 px-2 no-drag-region">
        {voiceStore.loading && (
          <Card variant="transparent" className="p-4 text-center text-sm text-muted">
            Loading voices...
          </Card>
        )}
        {voiceStore.voices.length > 0 ? (
          <div className="space-y-2 pb-3">
            {voiceStore.voices.map((voice) => (
              <Card
                key={voice.id}
                variant={store.playgroundStore.voiceId === voice.id ? 'tertiary' : 'secondary'}
                className={`group w-full items-stretch gap-0 p-0 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  store.playgroundStore.voiceId === voice.id ? 'ring-1 ring-accent/40' : ''
                }`}
              >
                <Card.Content className="flex-row items-center gap-3 p-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                    <Mic2 size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    {renamingId === voice.id ? (
                        <input
                          className="w-full text-sm bg-surface border border-border rounded px-2 py-1 outline-none focus:border-accent"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => handleRename(voice.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRename(voice.id);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                        />
                      ) : (
                        <button
                          type="button"
                          className="block w-full text-left outline-none"
                          onClick={() => { store.playgroundStore.voiceId = voice.id; }}
                        >
                          <div className="truncate text-sm font-medium text-foreground">{voice.id}</div>
                          <div className="truncate text-xs text-muted">
                            {voice.description || 'Reference voice'}
                          </div>
                        </button>
                      )}
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7"
                      onPress={() => {
                        setRenamingId(voice.id);
                        setRenameValue(voice.id);
                      }}
                      aria-label="Rename"
                    >
                      <Pencil size={12} />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7 text-danger"
                      onPress={() => handleDelete(voice.id)}
                      aria-label="Delete"
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </Card.Content>
              </Card>
            ))}
          </div>
        ) : (
          !voiceStore.loading && (
            <Card variant="transparent" className="m-2 p-5 text-center">
              <Card.Title className="text-sm">No voices loaded</Card.Title>
              <Card.Description className="text-xs">
                Refresh from server or upload a new reference.
              </Card.Description>
            </Card>
          )
        )}
      </ScrollShadow>

      {/* Add voice form */}
      {showAddForm ? (
        <Card variant="secondary" className="m-3 gap-3 p-3 no-drag-region">
          <Card.Header className="p-0">
            <Card.Title className="text-sm">New Voice</Card.Title>
            <Card.Description className="text-xs">Upload a sample and reference text.</Card.Description>
          </Card.Header>
          <Card.Content className="gap-2 p-0">
            <Input
              variant="secondary"
              placeholder="Voice ID"
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
            />
            <Input
              variant="secondary"
              placeholder="Description / Reference text"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              className="justify-start text-xs"
              onPress={() => fileInputRef.current?.click()}
            >
              {selectedFile ? selectedFile.name : 'Choose audio file'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            />
          </Card.Content>
          <Card.Footer className="gap-2 p-0">
            <Button size="sm" variant="primary" onPress={handleAdd} className="flex-1">
              <Upload size={14} />
              Upload
            </Button>
            <Button size="sm" variant="ghost" onPress={() => setShowAddForm(false)}>
              Cancel
            </Button>
          </Card.Footer>
        </Card>
      ) : (
        <div className="p-3 border-t border-separator/80 flex items-center justify-between no-drag-region">
          <Button
            size="sm"
            variant="primary"
            onPress={() => setShowAddForm(true)}
          >
            <Plus size={14} />
            New Voice
          </Button>
          <div className="flex items-center gap-2">
            {store.theme === 'light' ? <Sun size={14} className="text-muted" /> : <Moon size={14} className="text-muted" />}
            <Switch
              size="sm"
              isSelected={store.theme === 'light'}
              onChange={() => store.toggleTheme()}
            />
          </div>
        </div>
      )}
    </div>
  );
});

export default VoicePanel;
