import { useEffect } from 'react';

interface ShortcutHandlers {
  navigate: (path: string) => void;
  navigation: { path: string; shortcut?: string }[];
  setSearchOpen: (update: (previous: boolean) => boolean) => void;
  searchOpen: boolean;
  enabled: boolean;
}

export function primaryShortcutLabel(key: string): string {
  return /Mac|iPhone|iPad/.test(navigator.platform) ? `\u2318${key}` : `Ctrl+${key}`;
}

export function useShortcutBindings({
  navigate,
  navigation,
  setSearchOpen,
  searchOpen,
  enabled,
}: ShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return;

    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.isComposing || event.keyCode === 229 || event.repeat) return;
      if (!event.metaKey && !event.ctrlKey) return;
      if (!searchOpen && document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;

      const key = event.key.toLowerCase();
      if ((!event.shiftKey && key === 'k') || (event.shiftKey && key === 'p')) {
        event.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }

      if (event.shiftKey || searchOpen) return;
      const target = event.target;
      if (target instanceof HTMLElement &&
          (target.closest('input, textarea, select') || target.isContentEditable)) return;

      const item = navigation.find((entry) => entry.shortcut?.toLowerCase() === key);
      if (!item) return;
      event.preventDefault();
      navigate(item.path);
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [enabled, navigate, navigation, searchOpen, setSearchOpen]);
}
