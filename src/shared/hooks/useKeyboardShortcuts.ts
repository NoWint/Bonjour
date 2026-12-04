import { useEffect, useCallback, useRef } from 'react';

interface ShortcutHandlers {
  navigate: (id: string, params?: Record<string, string>) => void;
  setSearchOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  enabled: boolean;
}

export function useShortcutBindings({
  navigate,
  setSearchOpen,
  enabled,
}: ShortcutHandlers) {
  const refs = useRef({ navigate, setSearchOpen, enabled });
  refs.current = { navigate, setSearchOpen, enabled };

  const handler = useCallback((e: KeyboardEvent) => {
    if (!refs.current.enabled || e.defaultPrevented || e.altKey) return;

    const target = e.target instanceof HTMLElement ? e.target : null;
    const tag = target?.tagName;
    const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      if (isInput) return;
      e.preventDefault();
      refs.current.setSearchOpen((prev) => !prev);
      return;
    }

    if (e.key === 'Escape') {
      refs.current.setSearchOpen(false);
      return;
    }

    if (isInput) return;

    if (e.metaKey || e.ctrlKey) {
      switch (e.key.toLowerCase()) {
        case 'h': {
          e.preventDefault();
          refs.current.navigate('home');
          break;
        }
        case 'i': {
          e.preventDefault();
          refs.current.navigate('instances');
          break;
        }
        case 'v': {
          e.preventDefault();
          refs.current.navigate('versions');
          break;
        }
        case 'n': {
          e.preventDefault();
          refs.current.navigate('new_instance');
          break;
        }
        case ',': {
          e.preventDefault();
          refs.current.navigate('settings');
          break;
        }
        case 'l':
          e.preventDefault();
          refs.current.navigate('library');
          break;
        case 'm': {
          e.preventDefault();
          refs.current.navigate('mods');
          break;
        }
      }
      return;
    }

  }, []);

  useEffect(() => {
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}
