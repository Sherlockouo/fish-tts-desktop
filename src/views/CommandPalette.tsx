/**
 * Command Palette — Quick actions for TTS Workshop
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { observer } from 'mobx-react-lite';
import { Kbd } from '@heroui/react';
import { Search } from 'lucide-react';
import { useStore } from '../store';

interface CommandItem {
  id: string;
  label: string;
  action: () => void;
}

const CommandPalette: React.FC = observer(() => {
  const store = useStore();
  const { voiceStore, playgroundStore } = store;
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Build command list
  const commands: CommandItem[] = [
    {
      id: 'generate-current',
      label: 'Generate Current Page',
      action: () => {
        if (store.activePage === 'voices') {
          void playgroundStore.generate();
        } else if (store.activePage === 'studio') {
          if (store.scriptStore.lines.length === 0 && store.scriptStore.canGenerate && store.settingsStore.hasDeepSeekKey) {
            void store.scriptStore.generate();
          } else {
            void store.timelineStore.generateAll();
          }
        }
        close();
      },
    },
    {
      id: 'generate-script',
      label: 'Generate Script',
      action: () => { void store.scriptStore.generate(); close(); },
    },
    {
      id: 'generate-timeline',
      label: 'Generate Timeline Audio',
      action: () => { void store.timelineStore.generateAll(); close(); },
    },
    { id: 'refresh-voices', label: 'Refresh Voices', action: () => { voiceStore.fetchFromServer(); close(); } },
    { id: 'toggle-theme', label: 'Toggle Theme', action: () => { store.toggleTheme(); close(); } },
    { id: 'page-voice-test', label: 'Open Voice / Single Test', action: () => { store.setActivePage('voices'); close(); } },
    { id: 'page-studio', label: 'Open Script / Timeline', action: () => { store.setActivePage('studio'); close(); } },
    ...voiceStore.voices.map((v) => ({
      id: `voice-${v.id}`,
      label: `Select Voice: ${v.id}`,
      action: () => { playgroundStore.setVoiceId(v.id); close(); },
    })),
  ];

  const filteredCommands = query.trim()
    ? commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
    : commands;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const close = useCallback(() => {
    store.closeCommandPalette();
  }, [store]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(prev + 1, filteredCommands.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (filteredCommands[selectedIndex]) {
            filteredCommands[selectedIndex].action();
          }
          break;
        case 'Escape':
          e.preventDefault();
          close();
          break;
      }
    },
    [filteredCommands, selectedIndex, close]
  );

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-start justify-center pt-[120px] z-1000 animate-appearance-in"
      onClick={close}
    >
      <div
        className="w-[560px] max-h-[420px] bg-surface border border-separator rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-appearance-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="p-3 border-b border-separator">
          <div className="flex items-center gap-2 px-3 py-2 bg-surface-secondary rounded-xl">
            <Search size={16} className="text-muted shrink-0" />
            <input
              ref={inputRef}
              className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted"
              type="text"
              placeholder="Search commands..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2">
          {filteredCommands.map((cmd, idx) => (
            <button
              key={cmd.id}
              className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm text-left transition-colors
                ${idx === selectedIndex
                  ? 'bg-accent-soft text-accent'
                  : 'text-foreground hover:bg-surface-secondary'
                }`}
              onClick={() => cmd.action()}
              onMouseEnter={() => setSelectedIndex(idx)}
            >
              <span className="flex-1">{cmd.label}</span>
            </button>
          ))}
          {filteredCommands.length === 0 && query && (
            <div className="py-8 text-center text-sm text-muted">
              No results for "{query}"
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-4 px-4 py-2.5 border-t border-separator text-xs text-muted">
          <span className="flex items-center gap-1">
            <Kbd className="text-[10px]">↑↓</Kbd> Navigate
          </span>
          <span className="flex items-center gap-1">
            <Kbd className="text-[10px]">↵</Kbd> Select
          </span>
          <span className="flex items-center gap-1">
            <Kbd className="text-[10px]">esc</Kbd> Close
          </span>
        </div>
      </div>
    </div>
  );
});

export default CommandPalette;
