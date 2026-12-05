import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowDownRight, ArrowUp, Box, Compass, Play, Search, Settings2, ShoppingBag, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../../../shared/i18n';
import type { GameInstance } from '../../../../shared/api';
import { useLaunch } from '../../../../shared/stores/launchStore';
import { createPaletteEntries, searchPalette, type NavigationItem, type PaletteEntry } from './paletteEntries';
import styles from './LauncherPalette.module.css';

const resultIcons = { instance: Box, launch: Play, navigation: Compass, setting: Settings2, marketplace: ShoppingBag };

interface LauncherPaletteProps {
  navigation: NavigationItem[];
  instances: GameInstance[];
  onClose: () => void;
}

export default function LauncherPalette({ navigation, instances, onClose }: LauncherPaletteProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { launch, pending } = useLaunch();
  const listId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const activeRow = useRef<HTMLLIElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const trimmedQuery = query.trim();
  const entries = useMemo(() => createPaletteEntries(navigation, instances, t), [navigation, instances, t]);
  const results = useMemo(() => {
    const matches = searchPalette(entries, trimmedQuery, t('launcherPalette.playVerb'));
    if (trimmedQuery) {
      matches.push({
        id: 'search-marketplace',
        label: t('launcherPalette.searchMods', { query: trimmedQuery }),
        detail: '',
        kind: 'marketplace',
        path: `/mods?${new URLSearchParams({ q: trimmedQuery })}`,
      });
    }
    return matches;
  }, [entries, trimmedQuery, t]);
  const activeIndex = Math.min(selected, results.length - 1);

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const modal = dialog.current;
    modal?.showModal();
    input.current?.focus();
    return () => {
      if (modal?.open) modal.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, trimmedQuery]);

  function activate(result: PaletteEntry) {
    if (result.kind === 'launch') {
      if (pending.has(result.instance.id)) return;
      onClose();
      void launch(result.instance);
      return;
    }
    onClose();
    navigate(result.path);
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || !results.length) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((activeIndex + step + results.length) % results.length);
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      activate(results[activeIndex]);
    }
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label={t('launcherPalette.title')}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className={styles.surface}>
        <div className={styles.inputRow}>
          <Search size={19} aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-label={t('launcherPalette.title')}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            value={query}
            placeholder={t('launcherPalette.placeholder')}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={handleKeys}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <ul className={styles.results} id={listId} role="listbox" aria-label={t('launcherPalette.results')}>
          {results.map((result, index) => {
            const Icon = resultIcons[result.kind];
            const active = index === activeIndex;
            const busy = result.kind === 'launch' && pending.has(result.instance.id);
            return (
              <li
                key={result.id}
                ref={active ? activeRow : undefined}
                id={`${listId}-${index}`}
                className={styles.result}
                role="option"
                aria-selected={active}
                aria-disabled={busy || undefined}
                onPointerMove={() => setSelected(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => activate(result)}
              >
                <span className={styles.icon}><Icon size={17} aria-hidden="true" /></span>
                <span className={styles.text}>
                  <span className={styles.label}>{result.label}</span>
                  {result.detail && <span className={styles.detail}>{result.detail}</span>}
                </span>
                <span className={styles.kind}>{t(busy ? 'instances.launching' : `launcherPalette.kind.${result.kind}`)}</span>
                <ArrowDownRight size={14} className={styles.arrow} aria-hidden="true" />
              </li>
            );
          })}
        </ul>
        <div className={styles.footer} aria-hidden="true">
          <span><kbd><ArrowUp size={13} /></kbd><kbd><ArrowDown size={13} /></kbd></span>
          <span><kbd>Enter</kbd><kbd>Esc</kbd></span>
        </div>
      </div>
    </dialog>
  );
}
