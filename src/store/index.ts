/**
 * MobX RootStore — Central store orchestration for TTS Workshop
 * §3: Granular reactive state with per-property observability
 */
import { makeAutoObservable, action } from 'mobx';
import { createContext, useContext } from 'react';
import { VoiceStore } from './VoiceStore';
import { HistoryStore } from './HistoryStore';
import { PlaygroundStore } from './PlaygroundStore';
import { BatchStore } from './BatchStore';

export class RootStore {
  voiceStore: VoiceStore;
  historyStore: HistoryStore;
  playgroundStore: PlaygroundStore;
  batchStore: BatchStore;
  commandPaletteOpen = false;
  theme: 'dark' | 'light' = 'dark';
  toast: string | null = null;

  constructor() {
    this.voiceStore = new VoiceStore(this);
    this.historyStore = new HistoryStore(this);
    this.playgroundStore = new PlaygroundStore(this);
    this.batchStore = new BatchStore(this);
    this.theme = (localStorage.getItem('theme') as 'dark' | 'light') || 'dark';
    makeAutoObservable(this, {
      toggleTheme: action,
      openCommandPalette: action,
      closeCommandPalette: action,
      showToast: action,
      clearToast: action,
    });
  }

  openCommandPalette(): void {
    this.commandPaletteOpen = true;
  }

  closeCommandPalette(): void {
    this.commandPaletteOpen = false;
  }

  toggleTheme(): void {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', this.theme);
    document.documentElement.setAttribute('data-theme', this.theme);
  }

  showToast(message: string): void {
    this.toast = message;
    setTimeout(() => {
      this.clearToast();
    }, 4000);
  }

  clearToast(): void {
    this.toast = null;
  }

  /**
   * §9: Apply delta from sync engine to stores
   */
  applyDelta(_delta: SyncDelta): void {
    // TTS Workshop is local-only, no sync deltas expected
  }
}

export const StoreContext = createContext<RootStore>(null!);

export function useStore(): RootStore {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error('useStore must be used within StoreContext.Provider');
  }
  return store;
}
