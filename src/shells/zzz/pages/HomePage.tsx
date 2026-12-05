import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatError } from '../../../shared/utils/errorMapping';
import {
  api,
  type DownloadProgressEvent,
  type LaunchState,
  type RunningGameInfo,
  type GameInstance,
  type SystemInfo,
  type JreDownloadProgress,
  type MinecraftNewsEntry,
} from '../../../shared/api';
import { useAuth } from '../../../shared/stores/authStore';
import { useInstances } from '../../../shared/stores/instanceStore';
import { useToast } from '../../../shared/stores/toastStore';
import { useI18n } from '../../../shared/i18n';
import { useGreeting } from '../../../shared/hooks/useGreeting';
import { useLaunch } from '../../../shared/stores/launchStore';
import { Heading, SubLabel, AccentCorner } from '../components/layout';
import { StatusDot, Badge, ProgressBar, Tooltip, Modal } from '../components/ui';
import { Button } from '../components/ui';
import { Icon } from '../components/ui/Icon';
import { getLoaderIcon, getLoaderLabel } from '../../../shared/utils/loader';
import { formatPlaytime } from '../../../shared/utils/playtime';
import { useTheme } from '../../../shared/stores/themeStore';
import { CardSkeleton } from '../components/ui/Skeleton';
import GameConsole from '../components/ui/GameConsole';
import { SkinViewer3D } from '../components/ui';
import { relativeTime } from '../../../shared/utils/time';
import styles from './HomePage.module.css';

function usePollLaunchState(interval = 2000) {
  const [runningGames, setRunningGames] = useState<RunningGameInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let listenResolveCount = 0;

    const poll = async () => {
      try {
        if (cancelled) return;
        setRunningGames(await api.getRunningGames());
      } catch {
        /* empty */
      }
    };

    // 首次拉取一次（延迟 1.5s 避开启动期 IPC 竞争），之后改为事件驱动。
    // 之前每 2s 轮询 + 事件双轨，后台挂机 1 小时 = 1800 次冗余 IPC；
    // 且 listen() 异步未 resolve 时组件卸载会泄漏 listener（unlisten 仍为 null）。
    const initialTimer = setTimeout(poll, 1500);

    // 兜底心跳：仅在事件丢失时补偿（拉长到 30s，避免完全依赖事件）。
    const heartbeatTimer = setInterval(poll, Math.max(interval, 30000));

    import('@tauri-apps/api/event').then(({ listen }) => {
      // 组件已卸载则不注册，避免泄漏。
      if (cancelled) return;
      listen<{ state: string; instance_id?: string }>('launch-state-changed', () => {
        poll();
      }).then((fn) => {
        // 注册完成；若期间已卸载，立即取消注册。
        listenResolveCount += 1;
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    });

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(heartbeatTimer);
      unlisten?.();
      // listen() 可能在 cleanup 后才 resolve，无法在此清理；
      // 上面 cancelled 标志使 then 回调内自调用 fn() 兜底卸载。
      void listenResolveCount;
    };
  }, [interval]);
  return { runningGames };
}

function getInstanceLaunchState(runningGames: RunningGameInfo[], instanceId: string | null): LaunchState {
  if (!instanceId) return 'idle';
  const game = runningGames.find((g) => g.instance_id === instanceId);
  return game ? game.state : 'idle';
}

function InstanceCard({
  instance,
  isActive,
  isReady,
  onLaunch,
  onSelect,
}: {
  instance: GameInstance;
  isActive: boolean;
  isReady: boolean | null;
  onLaunch: (inst: GameInstance) => void;
  onSelect: (inst: GameInstance) => void;
}) {
  const { t } = useI18n();
  const loaderLabel = getLoaderLabel(instance.loader_type);
  const playtimeLabel = formatPlaytime(instance.playtime_seconds, 'played');

  return (
    <div
      className={`${styles.card} ${isActive ? styles['card--active'] : styles['card--default']} card-hover-glow`}
      onClick={() => onSelect(instance)}
    >
      {isActive && <div className={styles.card__accent} />}
      <div className={styles.card__body}>
        <Tooltip content={`${loaderLabel}${instance.loader_version ? ` ${instance.loader_version}` : ''}`}>
          <div
            className={`${styles.card__icon} ${isActive ? styles['card__icon--active'] : styles['card__icon--default']}`}
          >
            <Icon name={getLoaderIcon(instance.loader_type)} size={12} />
          </div>
        </Tooltip>
        <div className={styles.card__info}>
          <div className={styles.card__nameRow}>
            <span
              className={`${styles.card__name} ${isActive ? styles['card__name--active'] : styles['card__name--default']}`}
            >
              {instance.name}
            </span>
            <Badge variant="accent">{instance.version_id}</Badge>
            {instance.loader_type && <Badge variant="muted">{instance.loader_type}</Badge>}
          </div>
          <div className={styles.card__meta}>
            <span className={styles.card__metaItem}>
              {t('instances.lastPlayed')}: {relativeTime(instance.last_played)}
            </span>
            <span className={styles.card__metaSep}>.</span>
            <span className={styles.card__metaItem}>{playtimeLabel}</span>
            <span className={styles.card__metaSep}>.</span>
            <span className={styles.card__metaItem}>
              {isReady === null ? (
                <Icon name="hourglass" size={12} />
              ) : isReady ? (
                <>
                  <Icon name="checkCircle" size={12} /> {t('common.ready')}
                </>
              ) : (
                <>
                  <Icon name="warning" size={12} /> {t('common.needsDownload')}
                </>
              )}
            </span>
          </div>
        </div>
        <div className={styles.card__actions}>
          <Button
            variant="primary"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onLaunch(instance);
            }}
          >
            <Icon name="play" size={14} /> {t('home.playArea.start')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function PlayArea({
  instance,
  isBusy,
  launchState,
  javaVersion,
  sysInfo,
  onLaunch,
  onStop,
  stopping,
  t,
}: {
  instance: GameInstance | null;
  isBusy: boolean;
  launchState: LaunchState;
  javaVersion: number | null;
  sysInfo: SystemInfo | null;
  onLaunch: () => void;
  onStop: () => void;
  stopping: boolean;
  t: (key: string) => string;
}) {
  const stateLabel: Record<LaunchState, string> = {
    idle: t('home.stateLabel.idle'),
    checking: t('home.stateLabel.checking'),
    downloading: t('home.stateLabel.downloading'),
    validating: t('home.stateLabel.validating'),
    launching: t('home.stateLabel.launching'),
    running: t('home.stateLabel.running'),
    exited: t('home.stateLabel.exited'),
    crashed: t('home.stateLabel.crashed'),
    error: t('home.stateLabel.error'),
  };

  const isError = launchState === 'crashed' || launchState === 'error';
  const canClick = !!instance && !isBusy;

  return (
    <div className={styles.playArea}>
      <div
        className={`${styles.playArea__panel} ${canClick ? styles['playArea__panel--clickable'] : ''} ${isError ? styles['playArea__panel--error'] : ''}`}
        role={canClick ? 'button' : undefined}
        tabIndex={canClick ? 0 : undefined}
        aria-label={canClick ? t('common.launch') : undefined}
        onClick={canClick ? onLaunch : undefined}
        onKeyDown={canClick ? (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onLaunch();
          }
        } : undefined}
      >
        <AccentCorner position="topRight" />
        <AccentCorner position="bottomLeft" />
        <div className={styles.playArea__inner} />
        <div className={styles.playArea__decorLine} />

        <div className={styles.playArea__content}>
          {isBusy || launchState !== 'idle' ? (
            <div
              className={`${styles.playArea__stateText} ${isBusy ? styles['playArea__stateText--busy'] : styles['playArea__stateText--idle']}`}
            >
              {stateLabel[launchState]}
            </div>
          ) : (
            <>
              <div className={`${styles.playArea__playIcon} play-pulse`}>
                <Icon name="play" size={14} />
              </div>
              <div className={styles.playArea__startWord}>{t('home.playArea.start')}</div>
              <div className={styles.playArea__startWord}>{t('home.playArea.game')}</div>
            </>
          )}

          {instance ? (
            <div className={styles.playArea__instanceInfo}>
              <div className={styles.playArea__version}>{instance.version_id}</div>
              <div className={styles.playArea__details}>
                {instance.loader_type ? `${getLoaderLabel(instance.loader_type)} . ` : ''}
                {Math.round(instance.max_memory / 1024)}GB
              </div>
            </div>
          ) : (
            <div className={styles.playArea__noInstance}>{t('home.noInstances')}</div>
          )}

          <div className={styles.playArea__sysRow}>
            <StatusDot status={isBusy ? 'processing' : instance ? 'ready' : 'inactive'} />
            <span className={styles.playArea__sysText}>
              {isBusy ? t('home.playArea.busy') : t('home.playArea.sysReady')}
            </span>
          </div>
        </div>
      </div>

      {launchState === 'running' && (
        <Button variant="secondary" size="sm" disabled={stopping} onClick={onStop}>
          {t(stopping ? 'home.stoppingGame' : 'home.stopGame')}
        </Button>
      )}

      <div className={styles.quickStats}>
        <div className={styles.statCard}>
          <div className={styles.statCard__value}>
            {instance
              ? `${Math.round(instance.max_memory / 1024)}GB`
              : sysInfo
                ? `${Math.round(sysInfo.total_ram_mb / 1024)}GB`
                : '—'}
          </div>
          <div className={styles.statCard__label}>{t('home.playArea.ram')}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statCard__value}>
            {javaVersion ? `Java ${javaVersion}` : sysInfo?.java_version || '—'}
          </div>
          <div className={styles.statCard__label}>{t('home.playArea.jdk')}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statCard__value}>{sysInfo ? `${sysInfo.cpu_count}c` : '—'}</div>
          <div className={styles.statCard__label}>CPU</div>
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const { state: authState } = useAuth();
  const { state: instState } = useInstances();
  const { addToast } = useToast();
  const { t } = useI18n();
  const greeting = useGreeting(t);
  const { launch, pending } = useLaunch();
  const auth = authState.currentUser;
  const instances = instState.instances;
  const recentInstances = useMemo(
    () =>
      [...instances]
        .sort((a, b) => {
          if (!a.last_played && !b.last_played) return 0;
          if (!a.last_played) return 1;
          if (!b.last_played) return -1;
          return b.last_played.localeCompare(a.last_played);
        })
        .slice(0, 3),
    [instances],
  );
  const { runningGames } = usePollLaunchState();
  const { homeMode, setHomeMode, homeBackground, setHomeBackground, homeBlurEnabled, setHomeBlurEnabled } = useTheme();
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressEvent | null>(null);
  const [jreDownload, setJreDownload] = useState<JreDownloadProgress | null>(null);
  const [javaVersion, setJavaVersion] = useState<number | null>(null);
  const [error, setError] = useState('');
  const quickStartRequest = useRef(false);
  const [quickStarting, setQuickStarting] = useState(false);
  const [news, setNews] = useState<{ state: 'idle' | 'loading' } | { state: 'ready'; entries: MinecraftNewsEntry[] } | { state: 'error'; message: string }>({ state: 'idle' });
  const [selectedNews, setSelectedNews] = useState<MinecraftNewsEntry | null>(null);
  const [readyStates, setReadyStates] = useState<Record<string, boolean | null>>({});
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [showConsole, setShowConsole] = useState(false);
  const [showBgPopover, setShowBgPopover] = useState(false);
  const [showVersionPopup, setShowVersionPopup] = useState(false);
  const [skinUrl, setSkinUrl] = useState<string | null>(null);
  const [skinModel, setSkinModel] = useState<'default' | 'slim' | 'auto-detect'>('auto-detect');
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const activeInstance =
    recentInstances.find((i) => i.id === selectedInstanceId) ||
    (recentInstances.length > 0 ? recentInstances[0] : null);
  const launchState = getInstanceLaunchState(runningGames, activeInstance?.id ?? null);
  const stoppingState = getInstanceLaunchState(runningGames, stoppingId);
  useEffect(() => {
    if (stoppingId && stoppingState !== 'running') setStoppingId(null);
  }, [stoppingId, stoppingState]);

  const stopActiveGame = async () => {
    if (!activeInstance || stoppingId) return;
    setStoppingId(activeInstance.id);
    try {
      await api.cancelLaunch(activeInstance.id);
    } catch (error) {
      setStoppingId(null);
      addToast({ type: 'error', title: t('home.stopGame'), message: formatError(error) });
    }
  };
  const activeInstanceRunning = activeInstance
    ? runningGames.some(
        (g) =>
          g.instance_id === activeInstance.id &&
          g.state !== 'exited' &&
          g.state !== 'crashed' &&
          g.state !== 'error' &&
          g.state !== 'idle',
      )
    : false;
  const isBusy = activeInstanceRunning || (!!activeInstance && pending.has(activeInstance.id));
  const anyGameRunning = runningGames.some(
    (g) =>
      g.state === 'running' ||
      g.state === 'launching' ||
      g.state === 'checking' ||
      g.state === 'downloading' ||
      g.state === 'validating',
  );
  const loading = instState.loading;

  // Check ready state for recent instances — 延迟 2 秒避免与启动期 IPC 竞争
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const checkAll = async () => {
        const states: Record<string, boolean | null> = {};
        for (const inst of recentInstances) {
          if (cancelled) return;
          try {
            states[inst.id] = await api.checkInstanceReady(inst.id);
          } catch {
            states[inst.id] = null;
          }
        }
        if (!cancelled) setReadyStates(states);
      };
      if (recentInstances.length > 0) checkAll();
    }, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [recentInstances]);

  useEffect(() => {
    let cancelled = false;
    const unlisten = api.onDownloadProgress((progress) => {
      if (cancelled) return;
      setDownloadProgress(progress);
      if (progress.finished)
        setTimeout(() => {
          if (!cancelled) setDownloadProgress(null);
        }, 2000);
    });
    return () => {
      cancelled = true;
      unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unlisten = api.onJreDownloadProgress((p) => {
      if (cancelled) return;
      setJreDownload(p);
      if (p.downloaded >= p.total && p.total > 0) {
        setTimeout(() => {
          if (!cancelled) setJreDownload(null);
        }, 3000);
      }
    });
    return () => {
      cancelled = true;
      unlisten.then((fn) => fn());
    };
  }, []);

  // Java 检测和系统信息：延迟到首屏渲染后执行，避免 macOS 上
  // /usr/libexec/java_home 串行 spawn 11 个子进程阻塞启动。
  useEffect(() => {
    const timer = setTimeout(() => {
      api
        .findJava()
        .then((path) => api.checkJavaVersion(path).then(setJavaVersion))
        .catch(() => {});
      api
        .getSystemInfo()
        .then(setSysInfo)
        .catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  const loadNews = async () => {
    if (news.state === 'loading') return;
    setNews({ state: 'loading' });
    try {
      setNews({ state: 'ready', entries: await api.getMinecraftNews() });
    } catch (error) {
      setNews({ state: 'error', message: formatError(error) });
    }
  };

  // 获取当前账号的玩家皮肤 URL（极简模式左侧展示）
  useEffect(() => {
    if (homeMode !== 'minimalist') return;
    let cancelled = false;
    const loadSkin = async () => {
      try {
        const accounts = await api.listAccounts();
        const active = await api.getActiveAccount();
        const account = accounts.find((a) => a.id === active?.id) || active;
        if (!account || cancelled) return;
        // 优先使用本地皮肤
        if (account.local_skin_path) {
          const b64 = await api.readSkinFile(account.local_skin_path);
          if (cancelled) return;
          setSkinUrl(`data:image/png;base64,${b64}`);
          setSkinModel(account.local_skin_model === 'slim' ? 'slim' : 'default');
          return;
        }
        // Microsoft 账号：尝试获取在线皮肤
        if (
          account.access_token &&
          !account.access_token.startsWith('offline_') &&
          !account.access_token.startsWith('yggdrasil_')
        ) {
          try {
            const profile = await api.microsoftGetSkinProfile(account.access_token);
            if (cancelled) return;
            const activeSkin = profile.skins?.find((s) => s.state === 'ACTIVE');
            if (activeSkin?.url) {
              setSkinUrl(activeSkin.url);
              setSkinModel(activeSkin.variant === 'SLIM' ? 'slim' : 'default');
              return;
            }
          } catch {
            // token 可能过期，忽略
          }
        }
        // 回退：Crafatar 渲染服务
        if (account.uuid) {
          const cleanUuid = account.uuid.replace(/-/g, '');
          setSkinUrl(`https://crafatar.com/renders/body/${cleanUuid}?overlay&scale=6`);
          setSkinModel('auto-detect');
        }
      } catch {
        // 忽略错误
      }
    };
    const timer = setTimeout(loadSkin, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [homeMode, auth?.uuid]);

  const handleLaunch = useCallback(
    async (instance: GameInstance) => {
      setError('');
      const error = await launch(instance);
      if (error) setError(error);
    },
    [launch],
  );

  const handleQuickStart = useCallback(async () => {
    if (quickStartRequest.current) return;
    quickStartRequest.current = true;
    setQuickStarting(true);
    setError('');
    try {
      await api.quickStart();
      addToast({ type: 'success', title: t('instances.gameStarted') });
    } catch (e: unknown) {
      const msg = formatError(e) || t('home.quickStart.failed');
      setError(msg);
      addToast({ type: 'error', title: t('home.quickStart.failed'), message: msg });
    } finally {
      quickStartRequest.current = false;
      setQuickStarting(false);
    }
  }, [addToast, t]);

  // 背景图上传：仪表盘与极简模式共用
  const handleBackgroundUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result === 'string') {
          setHomeBackground(result);
          addToast({ type: 'success', title: t('home.minimalist.backgroundSettings'), message: file.name });
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    },
    [setHomeBackground, addToast, t],
  );

  // 根据模糊开关切换 body class（影响全局极简模式样式）
  useEffect(() => {
    if (homeMode === 'minimalist' && !homeBlurEnabled) {
      document.body.classList.add('home-blur-disabled');
    } else {
      document.body.classList.remove('home-blur-disabled');
    }
    return () => {
      document.body.classList.remove('home-blur-disabled');
    };
  }, [homeMode, homeBlurEnabled]);

  const handleClearBackground = useCallback(() => {
    setHomeBackground(null);
    setShowBgPopover(false);
  }, [setHomeBackground]);

  // 切换主页模式
  const handleToggleHomeMode = useCallback(() => {
    setHomeMode(homeMode === 'dashboard' ? 'minimalist' : 'dashboard');
    setShowBgPopover(false);
    setShowVersionPopup(false);
  }, [homeMode, setHomeMode]);

  return (
    <>
      {homeMode === 'minimalist' ? (
        <div className={`page-enter ${styles.minimalistPage}`}>
          {/* 左侧玩家皮肤模型（背景透明） */}
          <div className={styles.minimalistSkin}>
            <SkinViewer3D
              skinUrl={skinUrl}
              model={skinModel}
              width={240}
              height={360}
              className={styles.minimalistSkin__viewer}
            />
            <div className={styles.minimalistSkin__name}>{auth?.username || 'Player'}</div>
          </div>

          {/* 左上角账号信息 */}
          <div className={styles.minimalistAccount}>
            <div className={styles.minimalistAccount__avatar}>{(auth?.username || '?').charAt(0).toUpperCase()}</div>
            <span className={styles.minimalistAccount__name}>{auth?.username || 'Player'}</span>
            <span>·</span>
            <span>
              {instances.length} {t('home.instances')}
            </span>
          </div>

          {/* 左上角用户名下方的大标题招呼语（纯文字） */}
          <h1 className={styles.minimalistGreeting}>
            {anyGameRunning ? t('home.minimalist.continueGame') : greeting.title}
          </h1>

          {/* 右上角工具栏 */}
          <div className={styles.minimalistToolbar}>
            <div className={styles.topBar__sysStatus} style={{ marginRight: 4 }}>
              <StatusDot status={isBusy ? 'processing' : anyGameRunning ? 'processing' : 'ready'} />
              <span className={styles.topBar__sysText}>
                {anyGameRunning
                  ? t('home.topbar.runningCount', {
                      count: String(runningGames.filter((g) => g.state === 'running').length),
                    })
                  : launchState.toUpperCase()}
              </span>
            </div>
            <button
              onClick={handleToggleHomeMode}
              title={t('home.minimalist.modeToggle')}
              className={styles.minimalistBtn}
            >
              <Icon name="grid" size={12} /> {t('home.minimalist.dashboardMode')}
            </button>
            <button
              onClick={() => setShowBgPopover((v) => !v)}
              title={t('home.minimalist.backgroundSettings')}
              className={`${styles.minimalistBtn} ${showBgPopover ? styles['minimalistBtn--active'] : ''}`}
            >
              <Icon name="palette" size={12} /> {t('home.topbar.customize')}
            </button>
            <button
              onClick={() => setShowConsole((v) => !v)}
              className={`${styles.minimalistBtn} ${showConsole ? styles['minimalistBtn--active'] : ''}`}
            >
              <Icon name={showConsole ? 'chevronUp' : 'chevronDown'} size={12} /> {t('home.topbar.console')}
            </button>
          </div>

          {/* 背景设置浮层 */}
          {showBgPopover && (
            <div className={styles.bgPopover}>
              <div className={styles.bgPopover__title}>{t('home.minimalist.backgroundSettings')}</div>
              <div className={styles.bgPopover__hint}>{t('home.minimalist.backgroundHint')}</div>
              <div className={styles.bgPopover__actions}>
                <label className={styles.bgPopover__btn} title={t('home.topbar.uploadBackground')}>
                  <Icon name="upload" size={12} /> {t('home.minimalist.uploadBackground')}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleBackgroundUpload} />
                </label>
                {homeBackground && (
                  <button
                    onClick={handleClearBackground}
                    className={`${styles.bgPopover__btn} ${styles['bgPopover__btn--danger']}`}
                    title={t('home.topbar.clearBackground')}
                  >
                    <Icon name="cross" size={12} /> {t('home.minimalist.clearBackground')}
                  </button>
                )}
              </div>
              {/* 模糊效果开关 */}
              <div className={styles.bgPopover__toggleRow}>
                <span className={styles.bgPopover__toggleLabel}>{t('home.minimalist.blurEnabled')}</span>
                <button
                  onClick={() => setHomeBlurEnabled(!homeBlurEnabled)}
                  className={`${styles.bgPopover__toggle} ${homeBlurEnabled ? styles['bgPopover__toggle--on'] : ''}`}
                  role="switch"
                  aria-checked={homeBlurEnabled}
                  title={t('home.minimalist.blurEnabledDesc')}
                >
                  <span className={styles.bgPopover__toggleKnob} />
                </button>
              </div>
            </div>
          )}

          {/* 实例切换弹出菜单 */}
          {showVersionPopup && (
            <div className={styles.versionPopup}>
              <div className={styles.versionPopup__header}>{t('home.minimalist.switchVersion')}</div>
              {instances.length === 0 ? (
                <div className={styles.versionPopup__empty}>{t('home.minimalist.noInstance')}</div>
              ) : (
                instances.map((inst) => (
                  <div
                    key={inst.id}
                    className={`${styles.versionPopup__item} ${inst.id === activeInstance?.id ? styles['versionPopup__item--active'] : ''}`}
                    onClick={() => {
                      setSelectedInstanceId(inst.id);
                      setShowVersionPopup(false);
                    }}
                  >
                    <div className={styles.versionPopup__icon}>{(inst.name || '?').charAt(0).toUpperCase()}</div>
                    <div className={styles.versionPopup__info}>
                      <div className={styles.versionPopup__name}>{inst.name}</div>
                      <div className={styles.versionPopup__meta}>
                        {inst.version_id}
                        {inst.loader_type ? ` · ${inst.loader_type}` : ''}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* 下载进度浮层 */}
          {downloadProgress && !downloadProgress.finished && (
            <div className={styles.minimalistOverlay}>
              <div className={styles.minimalistOverlay__title}>
                {downloadProgress.phase === 'assets' ? t('home.downloadingAssets') : t('home.downloading')}
              </div>
              <ProgressBar
                progress={
                  downloadProgress.total > 0
                    ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
                    : 0
                }
                done={false}
              />
              <div className={styles.minimalistOverlay__stats}>
                {downloadProgress.completed}/{downloadProgress.total} · {downloadProgress.phase}
              </div>
            </div>
          )}

          {/* JRE 下载浮层 */}
          {jreDownload && jreDownload.downloaded < jreDownload.total && (
            <div className={styles.minimalistOverlay}>
              <div className={styles.minimalistOverlay__title}>{t('home.jreDownload.title')}</div>
              <div className={styles.bgPopover__hint}>
                {t('home.jreDownload.subtitle', { version: String(jreDownload.version) })}
              </div>
              <ProgressBar
                progress={jreDownload.total > 0 ? Math.round((jreDownload.downloaded / jreDownload.total) * 100) : 0}
                done={false}
              />
              <div className={styles.minimalistOverlay__stats}>
                {(jreDownload.downloaded / 1_048_576).toFixed(1)} MB / {(jreDownload.total / 1_048_576).toFixed(1)} MB
              </div>
            </div>
          )}

          {/* 错误提示 */}
          {error && <div className={styles.minimalistError}>{error}</div>}

          {/* 右下角启动按钮（HMCL 风格胶囊） */}
          <div className={styles.launchPane}>
            <button
              className={styles.launchPane__main}
              onClick={() => activeInstance && handleLaunch(activeInstance)}
              disabled={!activeInstance || isBusy}
              title={activeInstance ? t('home.minimalist.launch') : t('home.minimalist.launchHint')}
            >
              <span className={styles.launchPane__mainLabel}>
                {activeInstance ? t('home.minimalist.launch') : t('home.minimalist.launchNoVersion')}
              </span>
              {activeInstance && <span className={styles.launchPane__subLabel}>{activeInstance.name}</span>}
            </button>
            <button
              className={styles.launchPane__menu}
              onClick={() => setShowVersionPopup((v) => !v)}
              title={t('home.minimalist.switchVersion')}
            >
              <Icon name="chevronUp" size={16} />
            </button>
          </div>

          {/* 空实例时的新手引导 */}
          {instances.length === 0 && !loading && (
            <div className={styles.minimalistOverlay} style={{ maxWidth: 400 }}>
              <div className={styles.minimalistOverlay__title}>{t('home.welcomeNew')}</div>
              <div className={styles.bgPopover__hint} style={{ marginBottom: 12 }}>
                {t('home.welcomeNewDesc')}
              </div>
              <div className={styles.bgPopover__actions}>
                <Button variant="primary" size="md" onClick={handleQuickStart} disabled={isBusy || quickStarting}>
                  <Icon name="bolt" size={14} /> {t(quickStarting ? 'home.quickStart.preparing' : 'home.quickStart')}
                </Button>
                <Button variant="secondary" size="md" onClick={() => navigate('/instances/new')}>
                  + {t('home.newInstance')}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={`page-enter ${styles.page}`}>
          {/* New user hero */}
          {instances.length === 0 && !loading && (
            <div className={styles.emptyHero}>
              <div className={styles.emptyHero__glimmer} />
              <div className={styles.emptyHero__content}>
                <h2 className={styles.emptyHero__title}>{t('home.welcomeNew')}</h2>
                <p className={styles.emptyHero__desc}>{t('home.welcomeNewDesc')}</p>
                <div className={styles.emptyHero__actions}>
                  <Button variant="primary" size="lg" onClick={handleQuickStart} disabled={isBusy || quickStarting}>
                    {quickStarting ? (
                      t('home.quickStart.preparing')
                    ) : (
                      <>
                        <Icon name="bolt" size={14} /> {t('home.quickStart')}
                      </>
                    )}
                  </Button>
                  <Button variant="secondary-highlight" size="lg" onClick={() => navigate('/instances/new')}>
                    + {t('home.newInstance')}
                  </Button>
                </div>
                <p className={styles.emptyHero__hint}>{t('home.welcomeNewHint')}</p>
              </div>
            </div>
          )}

          {/* Download overlay */}
          {downloadProgress && !downloadProgress.finished && (
            <div className={styles.downloadOverlay}>
              <div className={styles.downloadPanel}>
                <Heading level="md">
                  {downloadProgress.phase === 'assets' ? t('home.downloadingAssets') : t('home.downloading')}
                </Heading>
                <div style={{ marginTop: 16 }}>
                  <ProgressBar
                    progress={
                      downloadProgress.total > 0
                        ? Math.round((downloadProgress.completed / downloadProgress.total) * 100)
                        : 0
                    }
                    done={false}
                  />
                </div>
                <div className={styles.downloadStats}>
                  <span className={styles.downloadStatItem}>
                    <span style={{ fontFamily: 'var(--font-mono)', color: '#FFE600' }}>
                      {downloadProgress.completed}/{downloadProgress.total}
                    </span>
                    {' . '}
                    {downloadProgress.phase}
                  </span>
                </div>
                {downloadProgress.current_url && (
                  <div className={styles.downloadFile} style={{ marginTop: 4 }}>
                    {downloadProgress.current_url.split('/').pop()}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* JRE download overlay */}
          {jreDownload && jreDownload.downloaded < jreDownload.total && (
            <div className={styles.downloadOverlay}>
              <div className={styles.downloadPanel}>
                <Heading level="md">{t('home.jreDownload.title')}</Heading>
                <div style={{ marginTop: 8, fontSize: '0.6em', color: '#888' }}>
                  {t('home.jreDownload.subtitle', { version: String(jreDownload.version) })}
                </div>
                <div style={{ marginTop: 16 }}>
                  <ProgressBar
                    progress={
                      jreDownload.total > 0 ? Math.round((jreDownload.downloaded / jreDownload.total) * 100) : 0
                    }
                    done={false}
                  />
                </div>
                <div className={styles.downloadStats}>
                  <span className={styles.downloadStatItem}>
                    <span style={{ fontFamily: 'var(--font-mono)', color: '#FFE600' }}>
                      {(jreDownload.downloaded / 1_048_576).toFixed(1)} MB /{' '}
                      {(jreDownload.total / 1_048_576).toFixed(1)} MB
                    </span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Error toast */}
          {error && <div className={styles.errorToast}>{error}</div>}

          {/* Top bar */}
          <div className={styles.topBar}>
            <div>
              <Heading level="xl">{greeting.title}</Heading>
              <div className={styles.topBar__stats}>
                <span className={styles.topBar__username}>{auth?.username}</span>
                <div className={styles.topBar__statSep} />
                <span className={styles.topBar__statText}>
                  {instances.length} {t('home.instances')}
                </span>
              </div>
            </div>
            <div className={styles.topBar__right} style={{ position: 'relative' }}>
              <div className={styles.topBar__sysStatus}>
                <StatusDot status={isBusy ? 'processing' : anyGameRunning ? 'processing' : 'ready'} />
                <span className={styles.topBar__sysText}>
                  {anyGameRunning
                    ? t('home.topbar.runningCount', {
                        count: String(runningGames.filter((g) => g.state === 'running').length),
                      })
                    : launchState.toUpperCase()}
                </span>
              </div>
              {/* 模式切换按钮：仪表盘 ↔ 极简 */}
              <button
                onClick={handleToggleHomeMode}
                title={t('home.minimalist.modeToggle')}
                className={styles.topBar__btn}
              >
                <Icon name="grid" size={12} /> {t('home.minimalist.minimalistMode')}
              </button>
              {/* 自定义按钮：打开背景设置浮层（两种模式都可用） */}
              <button
                onClick={() => setShowBgPopover((v) => !v)}
                title={t('home.minimalist.backgroundSettings')}
                className={`${styles.topBar__btn} ${showBgPopover ? styles['topBar__btn--active'] : ''}`}
              >
                <Icon name="palette" size={12} /> {t('home.topbar.customize')}
              </button>
              {showBgPopover && (
                <div className={styles.topBar__bgPopover}>
                  <div className={styles.topBar__bgPopoverTitle}>{t('home.minimalist.backgroundSettings')}</div>
                  <div className={styles.topBar__bgPopoverHint}>{t('home.minimalist.backgroundHint')}</div>
                  <div className={styles.topBar__bgPopoverActions}>
                    <label className={styles.topBar__bgPopoverBtn} title={t('home.topbar.uploadBackground')}>
                      <Icon name="upload" size={12} /> {t('home.minimalist.uploadBackground')}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleBackgroundUpload}
                      />
                    </label>
                    {homeBackground && (
                      <button
                        onClick={handleClearBackground}
                        className={`${styles.topBar__bgPopoverBtn} ${styles['topBar__bgPopoverBtn--danger']}`}
                        title={t('home.topbar.clearBackground')}
                      >
                        <Icon name="cross" size={12} /> {t('home.minimalist.clearBackground')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {loading && instances.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
            </div>
          ) : (
            <div className={styles.mainGrid}>
              {/* Left: instance list */}
              <div className={styles.instanceList}>
                <div className={styles.instanceList__header}>
                  <div className={styles.instanceList__title}>
                    <SubLabel>{t('home.instancesHeader')}</SubLabel>
                    <span className={styles.instanceList__count}>{String(instances.length).padStart(2, '0')}</span>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => navigate('/instances/new')}>
                    + {t('home.newInstance')}
                  </Button>
                </div>

                {instances.length === 0 ? (
                  <div className={styles.emptyState}>
                    <div className={styles.emptyState__bar} />
                    <div className={styles.emptyState__title}>{t('home.noInstancesTitle')}</div>
                    <div className={styles.emptyState__desc}>{t('home.noInstancesDesc')}</div>
                    <Button variant="primary" size="md" onClick={() => navigate('/instances/new')}>
                      + {t('home.newInstance')}
                    </Button>
                  </div>
                ) : (
                  recentInstances.map((inst) => (
                    <InstanceCard
                      key={inst.id}
                      instance={inst}
                      isActive={inst.id === (selectedInstanceId || recentInstances[0]?.id)}
                      isReady={readyStates[inst.id] ?? null}
                      onLaunch={handleLaunch}
                      onSelect={(inst) => setSelectedInstanceId(inst.id)}
                    />
                  ))
                )}

              </div>

              {/* Right: PLAY area + quick actions */}
              <div
                style={{
                  flex: 0.7,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  height: '100%',
                  minHeight: 0,
                  minWidth: 0,
                  overflowY: 'auto',
                }}
              >
                <PlayArea
                  instance={activeInstance}
                  isBusy={isBusy}
                  launchState={launchState}
                  javaVersion={javaVersion}
                  sysInfo={sysInfo}
                  onLaunch={() => activeInstance && handleLaunch(activeInstance)}
                  onStop={stopActiveGame}
                  stopping={stoppingId === activeInstance?.id}
                  t={t}
                />

                {/* Quick actions */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 6,
                  }}
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    style={{ justifyContent: 'center', fontSize: '0.55em' }}
                    onClick={() => navigate('/instances/new')}
                  >
                    + {t('home.quickActions.newInstance')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    style={{ justifyContent: 'center', fontSize: '0.55em' }}
                    onClick={() => navigate('/mods')}
                  >
                    <Icon name="download" size={14} /> {t('home.quickActions.browseMods')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    style={{ justifyContent: 'center', fontSize: '0.55em' }}
                    onClick={() => navigate('/versions')}
                  >
                    <Icon name="hexagon" size={14} /> {t('home.quickActions.versions')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    style={{ justifyContent: 'center', fontSize: '0.55em' }}
                    onClick={() => navigate('/settings')}
                  >
                    <Icon name="settings" size={14} /> {t('home.quickActions.settings')}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <details className={styles.newsFeed} onToggle={(event) => {
            if (event.currentTarget.open && news.state === 'idle') void loadNews();
          }}>
            <summary>{t('home.news')}</summary>
            {news.state === 'loading' && <p role="status">{t('common.loading')}</p>}
            {news.state === 'error' && (
              <div role="alert">
                <p>{news.message}</p>
                <Button variant="secondary" size="sm" onClick={loadNews}>{t('common.retry')}</Button>
              </div>
            )}
            {news.state === 'ready' && (news.entries.length ? (
              <ul>
                {news.entries.map((entry) => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => setSelectedNews(entry)}>
                      <span>{entry.title}</span>
                      {entry.date && <span>{entry.date}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p>{t('home.news.empty')}</p>)}
          </details>

          <GameConsole visible={showConsole} />

          {/* 资讯文章弹窗：点击 banner 打开 */}
          <Modal open={!!selectedNews} onClose={() => setSelectedNews(null)} title={selectedNews?.title || ''}>
            {selectedNews && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '70vh', overflow: 'auto' }}>
                {selectedNews.image_url && (
                  <img
                    src={selectedNews.image_url}
                    alt={selectedNews.title}
                    style={{ width: '100%', maxHeight: 240, objectFit: 'cover', borderRadius: 4 }}
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  {selectedNews.category && <Badge variant="accent">{selectedNews.category}</Badge>}
                  {selectedNews.tag && <Badge variant="default">{selectedNews.tag}</Badge>}
                  {selectedNews.date && (
                    <span
                      style={{ fontFamily: 'var(--font-mono)', fontSize: '0.55em', color: 'var(--color-text-muted)' }}
                    >
                      {selectedNews.date}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.7em', lineHeight: 1.6, color: 'var(--color-text)' }}>
                  {selectedNews.text}
                </div>
                {selectedNews.read_more_link && (
                  <a
                    href={selectedNews.read_more_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      alignSelf: 'flex-start',
                      fontSize: '0.65em',
                      color: 'var(--color-accent)',
                      textDecoration: 'none',
                      padding: '6px 12px',
                      border: '1px solid var(--color-accent)',
                      clipPath: 'polygon(0 0, calc(100% - 4px) 0, 100% 4px, 100% 100%, 4px 100%, 0 calc(100% - 4px))',
                    }}
                  >
                    {t('home.news.readMore')} →
                  </a>
                )}
              </div>
            )}
          </Modal>
        </div>
      )}
    </>
  );
}
