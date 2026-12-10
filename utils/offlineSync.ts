import { useEffect, useRef, useState } from 'react';
import { Blueprint } from '../types';
import { saveBlueprint } from '../services/db';
import { idbPutRecord, idbGetRecord, idbDeleteRecord, idbGetAllRecords } from './offlineIdb';

const DRAFT_KEY_PREFIX = 'tv_bp_draft_v1:';
const PENDING_QUEUE_KEY = 'tv_bp_pending_sync_v1';
const RECONNECT_BANNER_DURATION_MS = 3000;
const SLOW_LATENCY_THRESHOLD_MS = 1500;
const LATENCY_PROBE_INTERVAL_MS = 30000;
const LATENCY_PROBE_TIMEOUT_MS = 5000;

export interface BlueprintDraft {
  blueprintId: string;
  blueprint: Blueprint;
  timestamp: number;
  userId?: string;
}

export interface PendingBlueprintSave {
  blueprintId: string;
  blueprint: Blueprint;
  userId?: string;
  queuedAt: number;
  attempts: number;
  lastError?: string;
}

export type NetworkQuality = 'offline' | 'slow' | 'online';

export interface NetworkStatusResult {
  status: NetworkQuality;
  isOffline: boolean;
  isSlow: boolean;
  isOnline: boolean;
  justReconnected: boolean;
}

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

const isBrowser = () => typeof window !== 'undefined';

const getDraftStorageKey = (blueprintId: string) => `${DRAFT_KEY_PREFIX}${blueprintId}`;

const safeReadStorage = (key: string): string | null => {
  if (!isBrowser()) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeWriteStorage = (key: string, value: string): boolean => {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

const safeRemoveStorage = (key: string): void => {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors (e.g., private mode restrictions)
  }
};

/**
 * Save an unsaved blueprint draft locally in localStorage, keyed by blueprintId.
 */
export const saveBlueprintDraft = (
  blueprint: Blueprint,
  userId?: string
): BlueprintDraft | null => {
  if (!blueprint?.id) return null;
  const draft: BlueprintDraft = {
    blueprintId: blueprint.id,
    blueprint,
    timestamp: Date.now(),
    ...(userId ? { userId } : {}),
  };
  safeWriteStorage(getDraftStorageKey(blueprint.id), JSON.stringify(draft));
  void idbPutRecord('drafts', { id: blueprint.id, ...draft });
  return draft;
};

export const getBlueprintDraftAsync = async (
  blueprintId: string,
  userId?: string
): Promise<BlueprintDraft | null> => {
  const fromLs = getBlueprintDraft(blueprintId, userId);
  if (fromLs) return fromLs;
  const fromIdb = await idbGetRecord<BlueprintDraft>('drafts', blueprintId);
  if (!fromIdb || !fromIdb.blueprint) return null;
  if (userId && fromIdb.userId && fromIdb.userId !== userId) return null;
  return fromIdb;
};

/**
 * Retrieve a locally stored blueprint draft by blueprintId (optionally scoped to userId).
 */
export const getBlueprintDraft = (
  blueprintId: string,
  userId?: string
): BlueprintDraft | null => {
  if (!blueprintId) return null;
  const raw = safeReadStorage(getDraftStorageKey(blueprintId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as BlueprintDraft;
    if (!parsed || parsed.blueprintId !== blueprintId || !parsed.blueprint) {
      return null;
    }
    if (userId && parsed.userId && parsed.userId !== userId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

/**
 * Remove a locally stored blueprint draft after a successful server save.
 */
export const clearBlueprintDraft = (blueprintId: string): void => {
  if (!blueprintId) return;
  safeRemoveStorage(getDraftStorageKey(blueprintId));
  void idbDeleteRecord('drafts', blueprintId);
};

const readPendingQueueRaw = (): PendingBlueprintSave[] => {
  const raw = safeReadStorage(PENDING_QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingBlueprintSave =>
        Boolean(item && typeof item.blueprintId === 'string' && item.blueprint)
    );
  } catch {
    return [];
  }
};

const writePendingQueueRaw = (items: PendingBlueprintSave[]): void => {
  if (items.length === 0) {
    safeRemoveStorage(PENDING_QUEUE_KEY);
    return;
  }
  safeWriteStorage(PENDING_QUEUE_KEY, JSON.stringify(items));
};

/**
 * Return queued blueprint saves waiting to be synced to the server.
 */
export const getPendingBlueprintSaves = (userId?: string): PendingBlueprintSave[] => {
  const all = readPendingQueueRaw();
  if (!userId) return all;
  return all.filter((item) => !item.userId || item.userId === userId);
};

/**
 * Queue (or update) a blueprint save for automatic sync when online.
 */
export const queuePendingBlueprintSave = (
  blueprint: Blueprint,
  userId?: string
): PendingBlueprintSave[] => {
  if (!blueprint?.id) return readPendingQueueRaw();
  const existing = readPendingQueueRaw();
  const nextEntry: PendingBlueprintSave = {
    blueprintId: blueprint.id,
    blueprint,
    ...(userId ? { userId } : {}),
    queuedAt: Date.now(),
    attempts: 0,
  };
  const idx = existing.findIndex((item) => item.blueprintId === blueprint.id);
  const updated =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? nextEntry : item))
      : [...existing, nextEntry];
  writePendingQueueRaw(updated);
  void idbPutRecord('pendingSync', { id: blueprint.id, ...nextEntry });
  return updated;
};

export const getPendingBlueprintSavesAsync = async (userId?: string): Promise<PendingBlueprintSave[]> => {
  const lsItems = getPendingBlueprintSaves(userId);
  const idbItems = await idbGetAllRecords<PendingBlueprintSave>('pendingSync');
  const merged = new Map<string, PendingBlueprintSave>();
  [...idbItems, ...lsItems].forEach((item) => {
    if (!item?.blueprintId || !item.blueprint) return;
    if (userId && item.userId && item.userId !== userId) return;
    const prev = merged.get(item.blueprintId);
    if (!prev || item.queuedAt >= prev.queuedAt) merged.set(item.blueprintId, item);
  });
  return Array.from(merged.values());
};

/**
 * Remove a blueprint from the pending offline sync queue.
 */
export const removePendingBlueprintSave = (blueprintId: string): void => {
  if (!blueprintId) return;
  const remaining = readPendingQueueRaw().filter(
    (item) => item.blueprintId !== blueprintId
  );
  writePendingQueueRaw(remaining);
  void idbDeleteRecord('pendingSync', blueprintId);
};

let activeFlushPromise: Promise<{ syncedIds: string[]; failedIds: string[] }> | null = null;

export interface FlushPendingOptions {
  userId?: string;
  onSynced?: (blueprintId: string, blueprint: Blueprint) => void;
  onError?: (blueprintId: string, error: unknown) => void;
}

/**
 * Flush all queued blueprint saves to the server using saveBlueprint.
 * Deduplicates concurrent flush calls and stops early if the browser goes offline.
 */
export const flushPendingBlueprintSaves = async (
  options?: FlushPendingOptions
): Promise<{ syncedIds: string[]; failedIds: string[] }> => {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  activeFlushPromise = (async () => {
    const syncedIds: string[] = [];
    const failedIds: string[] = [];

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { syncedIds, failedIds };
    }

    const targets = getPendingBlueprintSaves(options?.userId);
    for (const item of targets) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        failedIds.push(item.blueprintId);
        continue;
      }
      try {
        await saveBlueprint(item.blueprint);
        removePendingBlueprintSave(item.blueprintId);
        syncedIds.push(item.blueprintId);
        options?.onSynced?.(item.blueprintId, item.blueprint);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const currentQueue = readPendingQueueRaw();
        const updatedQueue = currentQueue.map((entry) =>
          entry.blueprintId === item.blueprintId
            ? { ...entry, attempts: entry.attempts + 1, lastError: message }
            : entry
        );
        writePendingQueueRaw(updatedQueue);
        failedIds.push(item.blueprintId);
        options?.onError?.(item.blueprintId, err);
      }
    }

    return { syncedIds, failedIds };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
};

// Automatically flush queued saves whenever the browser transitions back online.
if (isBrowser()) {
  const autoSyncKey = '__tvOfflineSyncListenerAttached';
  const win = window as unknown as Record<string, unknown>;
  if (!win[autoSyncKey]) {
    win[autoSyncKey] = true;
    window.addEventListener('online', () => {
      void flushPendingBlueprintSaves();
    });
  }
}

const getNavigatorConnection = (): NetworkInformationLike | undefined => {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection;
};

const isSlowConnectionInfo = (conn: NetworkInformationLike | undefined): boolean => {
  if (!conn) return false;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') {
    return true;
  }
  if (typeof conn.downlink === 'number' && conn.downlink < 0.5) {
    return true;
  }
  if (typeof conn.rtt === 'number' && conn.rtt > 1000) {
    return true;
  }
  return false;
};

type LatencyListener = (isSlow: boolean) => void;
const latencyListeners = new Set<LatencyListener>();
let lastMeasuredSlowLatency = false;

/**
 * Report an observed API fetch duration (in ms) to update slow-network detection.
 */
export const reportFetchLatency = (durationMs: number): void => {
  const nextSlow = durationMs > SLOW_LATENCY_THRESHOLD_MS;
  if (nextSlow !== lastMeasuredSlowLatency) {
    lastMeasuredSlowLatency = nextSlow;
    latencyListeners.forEach((listener) => listener(nextSlow));
  }
};

const probeFetchLatency = async (): Promise<boolean> => {
  if (!isBrowser() || navigator.onLine === false) return false;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), LATENCY_PROBE_TIMEOUT_MS);
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    await fetch('/manifest.json', {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    });
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    const isSlow = elapsed > SLOW_LATENCY_THRESHOLD_MS;
    reportFetchLatency(elapsed);
    return isSlow;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      reportFetchLatency(LATENCY_PROBE_TIMEOUT_MS + 1);
      return true;
    }
    return lastMeasuredSlowLatency;
  } finally {
    window.clearTimeout(timeoutId);
  }
};

/**
 * React hook that tracks network status ('offline' | 'slow' | 'online')
 * and `justReconnected` (true for ~3s after returning from offline to online).
 */
export const useNetworkStatus = (): NetworkStatusResult => {
  const initialOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const [isOnlineState, setIsOnlineState] = useState<boolean>(initialOnline);
  const [isSlowInfo, setIsSlowInfo] = useState<boolean>(() =>
    isSlowConnectionInfo(getNavigatorConnection())
  );
  const [isSlowLatency, setIsSlowLatency] = useState<boolean>(lastMeasuredSlowLatency);
  const [justReconnected, setJustReconnected] = useState<boolean>(false);

  const wasOfflineRef = useRef<boolean>(!initialOnline);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isBrowser()) return;

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const handleOnline = () => {
      setIsOnlineState(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setJustReconnected(true);
        clearReconnectTimer();
        reconnectTimerRef.current = window.setTimeout(() => {
          setJustReconnected(false);
          reconnectTimerRef.current = null;
        }, RECONNECT_BANNER_DURATION_MS);
      }
      void probeFetchLatency();
    };

    const handleOffline = () => {
      wasOfflineRef.current = true;
      clearReconnectTimer();
      setJustReconnected(false);
      setIsOnlineState(false);
    };

    const conn = getNavigatorConnection();
    const handleConnectionChange = () => {
      setIsSlowInfo(isSlowConnectionInfo(conn));
    };

    const handleLatencyUpdate: LatencyListener = (slow) => {
      setIsSlowLatency(slow);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    conn?.addEventListener?.('change', handleConnectionChange);
    latencyListeners.add(handleLatencyUpdate);

    // Initial latency probe and periodic check while tab is visible
    if (navigator.onLine !== false) {
      void probeFetchLatency();
    }
    const probeInterval = window.setInterval(() => {
      if (navigator.onLine !== false && document.visibilityState === 'visible') {
        void probeFetchLatency();
      }
    }, LATENCY_PROBE_INTERVAL_MS);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      conn?.removeEventListener?.('change', handleConnectionChange);
      latencyListeners.delete(handleLatencyUpdate);
      window.clearInterval(probeInterval);
      clearReconnectTimer();
    };
  }, []);

  const isOffline = !isOnlineState;
  const isSlow = !isOffline && (isSlowInfo || isSlowLatency);
  const status: NetworkQuality = isOffline ? 'offline' : isSlow ? 'slow' : 'online';

  return {
    status,
    isOffline,
    isSlow,
    isOnline: !isOffline,
    justReconnected,
  };
};
