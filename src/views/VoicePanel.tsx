/**
 * VoicePanel — Voice library CRUD in left sidebar
 */
import React, { useState, useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Input, Switch } from '@heroui/react';
import { RefreshCw, Plus, Pencil, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store';

const VoicePanel: React.FC = observer(() => {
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

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="pt-12 px-4 pb-3 drag-region">
        <div className="flex items-center justify-between no-drag-region">
          <h1 className="text-sm font-semibold text-foreground">Voices</h1>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() => voiceStore.fetchFromServer()}
            aria-label="Refresh from server"
          >
            <RefreshCw size={14} />
          </Button>
        </div>
      </div>

      {/* Voice list */}
      <div className="flex-1 overflow-y-auto px-2 no-drag-region">
        {voiceStore.loading && (
          <div className="text-center text-sm text-muted py-4">Loading...</div>
        )}
        {voiceStore.voices.length > 0 ? (
          <div className="space-y-1">
            {voiceStore.voices.map((voice) => (
              <div
                key={voice.id}
                className={`group flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors
                  ${store.playgroundStore.voiceId === voice.id
                    ? 'bg-accent-soft text-accent'
                    : 'hover:bg-surface-secondary text-foreground'
                  }`}
                onClick={() => { store.playgroundStore.voiceId = voice.id; }}
              >
                {renamingId === voice.id ? (
                  <input
                    className="flex-1 text-sm bg-surface-secondary border border-border rounded px-2 py-1 outline-none focus:border-accent"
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
                  <span className="flex-1 text-sm truncate">{voice.id}</span>
                )}
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="w-6 h-6 min-w-6"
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
                    className="w-6 h-6 min-w-6 text-danger"
                    onPress={() => handleDelete(voice.id)}
                    aria-label="Delete"
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          !voiceStore.loading && (
            <div className="text-center text-sm text-muted py-8">
              No voices loaded
            </div>
          )
        )}
      </div>

      {/* Add voice form */}
      {showAddForm ? (
        <div className="p-3 border-t border-separator space-y-2 no-drag-region">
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
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="flex-1 text-xs"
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
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onPress={handleAdd} className="flex-1">
              <Upload size={14} />
              Upload
            </Button>
            <Button size="sm" variant="ghost" onPress={() => setShowAddForm(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="p-3 border-t border-separator flex items-center justify-between no-drag-region">
          <Button
            size="sm"
            variant="ghost"
            onPress={() => setShowAddForm(true)}
          >
            <Plus size={14} />
            New Voice
          </Button>
          <Switch
            size="sm"
            isSelected={store.theme === 'light'}
            onChange={() => store.toggleTheme()}
          />
        </div>
      )}
    </div>
  );
});

export default VoicePanel;
