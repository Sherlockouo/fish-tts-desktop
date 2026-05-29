/**
 * Keyboard Shortcuts — Input routing system on local data
 * §7: Every action via keyboard. Single-key shortcuts for top actions.
 */
import type { RootStore } from '../store';

/**
 * Register global keyboard shortcuts.
 * §7: Command palette (Cmd+K), generate (g), tab-switch (1/2), theme (t).
 */
export function registerShortcuts(store: RootStore): void {
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const isInputFocused =
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable;

    // §7: Cmd+K → Command palette (works even in inputs)
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      if (store.commandPaletteOpen) {
        store.closeCommandPalette();
      } else {
        store.openCommandPalette();
      }
      return;
    }

    // Don't trigger single-key shortcuts when typing in inputs
    if (isInputFocused) return;

    switch (e.key) {
      // 'g' → Generate TTS for current text
      case 'g': {
        e.preventDefault();
        store.playgroundStore.generate();
        break;
      }

      // '1' → Single mode
      case '1': {
        store.playgroundStore.setActiveTab('single');
        break;
      }

      // '2' → Batch mode
      case '2': {
        store.playgroundStore.setActiveTab('batch');
        break;
      }

      // Escape → close command palette
      case 'Escape': {
        if (store.commandPaletteOpen) {
          store.closeCommandPalette();
        }
        break;
      }

      // 't' → Toggle theme
      case 't': {
        store.toggleTheme();
        break;
      }
    }
  });
}
