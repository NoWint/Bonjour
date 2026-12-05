import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { usePluginManager } from '../../plugins/core/PluginProvider';
import { api, type GameInstance } from '../api';
import { useI18n } from '../i18n';
import { formatError, handleAuthExpired } from '../utils/errorMapping';
import { useAuth } from './authStore';
import { useToast } from './toastStore';

interface LaunchController {
  pending: ReadonlySet<string>;
  launch: (instance: GameInstance) => Promise<string | null>;
}

const LaunchContext = createContext<LaunchController | null>(null);

export function LaunchProvider({ children }: { children: ReactNode }) {
  const { state: { currentUser } } = useAuth();
  const { addToast } = useToast();
  const { t } = useI18n();
  const pluginManager = usePluginManager();
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const launch = useCallback(async (instance: GameInstance) => {
    const id = instance.id;
    if (inFlight.current.has(id)) return null;
    if (!currentUser) {
      const message = t('instances.signInToLaunch');
      addToast({ type: 'error', title: t('instances.launchFailed'), message });
      return message;
    }

    inFlight.current.add(id);
    setPending(new Set(inFlight.current));
    const hookArgs = { instanceId: id, instanceName: instance.name, versionId: instance.version_id };
    const start = () => api.launchGame(
      instance.version_id,
      instance.version_url,
      currentUser.username,
      currentUser.uuid,
      currentUser.access_token,
      instance.max_memory,
      instance.min_memory,
      instance.java_path ?? undefined,
      instance.jvm_args ?? undefined,
      id,
    );

    let approved = false;
    let error: string | undefined;
    try {
      const decision = await pluginManager.emitLifecycleHook('beforeInstanceLaunch', hookArgs);
      approved = decision.allow;
      if (!approved) {
        error = decision.reason || t('instances.launchBlocked');
        addToast({ type: 'warning', title: t('instances.launchBlocked'), message: error });
        return error;
      }
      try {
        await start();
      } catch (failure) {
        if (!(await handleAuthExpired(failure))) throw failure;
        await start();
      }
      addToast({ type: 'success', title: t('instances.gameStarted'), message: instance.name });
      return null;
    } catch (failure) {
      error = formatError(failure);
      addToast({ type: 'error', title: t('instances.launchFailed'), message: error });
      return error;
    } finally {
      inFlight.current.delete(id);
      setPending(new Set(inFlight.current));
      if (approved) {
        void pluginManager.emitLifecycleHook('afterInstanceLaunch', { ...hookArgs, success: !error, error });
      }
    }
  }, [addToast, currentUser, pluginManager, t]);

  return <LaunchContext.Provider value={{ pending, launch }}>{children}</LaunchContext.Provider>;
}

export function useLaunch() {
  const controller = useContext(LaunchContext);
  if (!controller) throw new Error('useLaunch must be used within LaunchProvider');
  return controller;
}
