import { useRef, useCallback } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { User, Bot, Search } from 'lucide-react';
import { useI18n } from '../../../../shared/i18n';
import { primaryShortcutLabel } from '../../../../shared/hooks/useKeyboardShortcuts';
import { useTheme, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX } from '../../../../shared/stores/themeStore';
import type { NavigationItem } from '../palette/paletteEntries';
import styles from './Sidebar.module.css';

interface SidebarProps {
  navItems: NavigationItem[];
  username?: string;
  accountType?: string;
  totalPlaytimeHours?: number;
  onAIToggle?: () => void;
  onSearch: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  navItems,
  username = 'Player',
  accountType = 'OFFLINE',
  totalPlaytimeHours = 0,
  onAIToggle,
  onSearch,
}) => {
  const { t } = useI18n();
  const location = useLocation();
  const mainItems = navItems.filter((item) => !['settings'].includes(item.id));
  const settingsItem = navItems.find((item) => item.id === 'settings');

  const getIsActive = (path: string) => {
    const current = location.pathname;
    // /versions 仅对应游戏版本下载页
    if (path === '/versions') {
      return current === '/versions' || current.startsWith('/versions/');
    }
    // /mods 模组市场：含 /store/* 内容详情页（旧入口）
    if (path === '/mods') {
      return current === '/mods' || current === '/store' || current.startsWith('/store/') || current.startsWith('/mods/');
    }
    return current === path || current.startsWith(path + '/');
  };

  const { setSidebarWidth } = useTheme();
  const resizingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      resizingRef.current = true;
      startXRef.current = e.clientX;
      // 读取当前实际宽度
      const sidebarEl = document.querySelector(`.${styles.sidebar}`) as HTMLElement | null;
      startWidthRef.current = sidebarEl ? sidebarEl.offsetWidth : 248;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: MouseEvent) => {
        if (!resizingRef.current) return;
        const delta = ev.clientX - startXRef.current;
        const next = Math.round(
          Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, startWidthRef.current + delta))
        );
        setSidebarWidth(next);
      };
      const onUp = () => {
        resizingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [setSidebarWidth]
  );

  return (
    <aside className={styles.sidebar}>
      <div
        className={styles.sidebar__resizer}
        onMouseDown={handleResizeStart}
        title={t('settings.sidebarWidth')}
        role="separator"
        aria-orientation="vertical"
      />
      <div className={`${styles.sidebar__logo} float-subtle`}>
        <div className={`${styles.sidebar__logoIcon} neon-flicker`} />
        <span className={styles.sidebar__logoText}>BONNEXT</span>
      </div>

      <button
        type="button"
        className={styles.sidebar__search}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          onSearch();
        }}
        aria-label={t('launcherPalette.title')}
        aria-keyshortcuts="Meta+K Control+K"
        title={t('launcherPalette.title')}
      >
        <Search size={15} aria-hidden="true" />
        <span>{t('common.search')}</span>
        <kbd aria-hidden="true">{primaryShortcutLabel('K')}</kbd>
      </button>

      <nav className={styles.sidebar__nav} aria-label={t('sidebar.nav.ariaLabel')}>
        {mainItems.map((item) => {
          const isActive = getIsActive(item.path);
          return (
            <NavLink
              key={item.id}
              to={item.path}
              className={`${styles.sidebar__navItem} ${isActive ? styles['sidebar__navItem--active'] : ''}`}
              title={item.shortcut ? t('sidebar.nav.shortcutTitle', { shortcut: item.shortcut }) : undefined}
              aria-current={isActive ? 'page' : undefined}
            >
              {isActive && (
                <motion.div
                  className={styles.sidebar__activeIndicator}
                  layoutId="sidebar-active-indicator"
                  transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                />
              )}
              <span>{item.label}</span>
              {item.shortcut && <span className={styles.sidebar__navShortcut}>{primaryShortcutLabel(item.shortcut)}</span>}
            </NavLink>
          );
        })}

        {settingsItem && (
          <>
            <div className={styles.sidebar__navDivider} />
            <NavLink
              to={settingsItem.path}
              className={`${styles.sidebar__navItem} ${
                getIsActive(settingsItem.path) ? styles['sidebar__navItem--active'] : ''
              }`}
              title={settingsItem.shortcut ? t('sidebar.nav.shortcutTitle', { shortcut: settingsItem.shortcut }) : undefined}
            >
              {getIsActive(settingsItem.path) && (
                <motion.div
                  className={styles.sidebar__activeIndicator}
                  layoutId="sidebar-active-indicator"
                  transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                />
              )}
              <span>{settingsItem.label}</span>
              {settingsItem.shortcut && <span className={styles.sidebar__navShortcut}>^{settingsItem.shortcut}</span>}
            </NavLink>
          </>
        )}
      </nav>

      <div className={styles.sidebar__spacer} />

      <div className={styles.sidebar__playtime}>
        <div className={styles.sidebar__playtimeLabel}>{t('sidebar.total')}</div>
        <div>
          <span className={styles.sidebar__playtimeValue}>{totalPlaytimeHours.toFixed(1)}</span>
          <span className={styles.sidebar__playtimeUnit}>{t('common.unit.hours')}</span>
        </div>
      </div>

      {onAIToggle && (
        <button className={styles.sidebar__aiBtn} onClick={onAIToggle} title={t('sidebar.ai.assistantTitle')}>
          <Bot size={14} />
          <span className={styles.sidebar__aiBtnText}>{t('sidebar.ai.assistantLabel')}</span>
        </button>
      )}

      <div className={styles.sidebar__bottom}>
        <div className={styles.sidebar__user}>
          <div className={styles.sidebar__userAvatar}>
            <User size={14} />
          </div>
          <div>
            <div className={styles.sidebar__userName}>{username || t('sidebar.user.defaultName')}</div>
            <div className={styles.sidebar__userType}>{accountType || t('sidebar.user.defaultAccountType')}</div>
          </div>
        </div>
      </div>
    </aside>
  );
};
