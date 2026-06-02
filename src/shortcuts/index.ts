/**
 * Keyboard Shortcuts — Input routing system on local data
 * §7: Every action via keyboard. Single-key shortcuts for top actions.
 */
import type { RootStore } from '../store';

/**
 * Register global keyboard shortcuts.
 * §7: Command palette (Cmd+K), generate (g), page switch (1/2), theme (t).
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
      // 'g' → Generate for the current page
      case 'g': {
        e.preventDefault();
        if (store.activePage === 'voices') {
          void store.playgroundStore.generate();
        } else if (store.activePage === 'studio') {
          if (store.scriptStore.lines.length === 0 && store.scriptStore.canGenerate && store.settingsStore.hasDeepSeekKey) {
            void store.scriptStore.generate();
          } else {
            void store.timelineStore.generateAll();
          }
        }
        break;
      }

      // '1' → Script / Timeline studio
      case '1': {
        store.setActivePage('studio');
        break;
      }

      // '2' → Voice management / Single test
      case '2': {
        store.setActivePage('voices');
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
