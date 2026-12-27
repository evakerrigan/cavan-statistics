import type {
  Dataset,
  HiddenChartYears,
  ManualShoot,
  ShootMerges,
  ShootTitles,
} from '@/types/cavan';

const DATASET_KEY = 'dataset';
const MANUAL_SHOOTS_KEY = 'manualShoots';
const SHOOT_TITLES_KEY = 'shootTitles';
const SHOOT_MERGES_KEY = 'shootMerges';
const HIDDEN_CHART_YEARS_KEY = 'hiddenChartYears';
const PARTIAL_SYNC_KEY = 'partialSync';
const SYNC_LOCK_KEY = 'syncLock';
const SYNC_LOCK_TTL_MS = 60_000;

type SyncLock = {
  owner: string;
  updatedAt: number;
};

// Outside the extension (plain `npm run dev`) chrome.storage is unavailable,
// so fall back to localStorage to keep the UI usable while developing.
const hasChromeStorage = () =>
  typeof chrome !== 'undefined' && !!chrome.storage?.local;

const read = async <T>(key: string): Promise<T | null> => {
  try {
    if (hasChromeStorage()) {
      const stored = await chrome.storage.local.get(key);
      return (stored[key] as T | undefined) ?? null;
    }
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const write = async (key: string, value: unknown): Promise<void> => {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  localStorage.setItem(key, JSON.stringify(value));
};

export const loadDataset = () => read<Dataset>(DATASET_KEY);

export const saveDataset = (dataset: Dataset) => write(DATASET_KEY, dataset);

export const loadManualShoots = async () =>
  (await read<ManualShoot[]>(MANUAL_SHOOTS_KEY)) ?? [];

export const saveManualShoots = (shoots: ManualShoot[]) =>
  write(MANUAL_SHOOTS_KEY, shoots);

export const loadShootTitles = async () =>
  (await read<ShootTitles>(SHOOT_TITLES_KEY)) ?? {};

export const saveShootTitles = (titles: ShootTitles) =>
  write(SHOOT_TITLES_KEY, titles);

export const loadShootMerges = async () =>
  (await read<ShootMerges>(SHOOT_MERGES_KEY)) ?? {};

export const saveShootMerges = (merges: ShootMerges) =>
  write(SHOOT_MERGES_KEY, merges);

export const loadHiddenChartYears = async () =>
  (await read<HiddenChartYears>(HIDDEN_CHART_YEARS_KEY)) ?? {};

export const saveHiddenChartYears = (hidden: HiddenChartYears) =>
  write(HIDDEN_CHART_YEARS_KEY, hidden);

export const loadPartialSync = <T = unknown>(): Promise<T | null> =>
  read<T>(PARTIAL_SYNC_KEY);

export const savePartialSync = (partial: unknown): Promise<void> =>
  write(PARTIAL_SYNC_KEY, partial);

export const clearPartialSync = async (): Promise<void> => {
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(PARTIAL_SYNC_KEY);
    return;
  }
  try {
    localStorage.removeItem(PARTIAL_SYNC_KEY);
  } catch {
    // Ignore when storage is unavailable.
  }
};

export const acquireSyncLock = async (owner: string): Promise<boolean> => {
  const current = await read<SyncLock>(SYNC_LOCK_KEY);
  if (
    current &&
    current.owner !== owner &&
    Date.now() - current.updatedAt < SYNC_LOCK_TTL_MS
  ) {
    return false;
  }
  await write(SYNC_LOCK_KEY, {
    owner,
    updatedAt: Date.now(),
  } satisfies SyncLock);
  return true;
};

export const refreshSyncLock = async (owner: string): Promise<void> => {
  await write(SYNC_LOCK_KEY, {
    owner,
    updatedAt: Date.now(),
  } satisfies SyncLock).catch(() => undefined);
};

export const releaseSyncLock = async (owner: string): Promise<void> => {
  const current = await read<SyncLock>(SYNC_LOCK_KEY);
  if (current && current.owner !== owner) return;
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(SYNC_LOCK_KEY).catch(() => undefined);
    return;
  }
  try {
    localStorage.removeItem(SYNC_LOCK_KEY);
  } catch {
    // Ignore when storage is unavailable.
  }
};

/**
 * Removes everything the extension keeps in this browser: synced data, the
 * user's own shoots, names and joins, hidden chart years, and the theme /
 * language choice.
 */
export const clearAllData = async (): Promise<void> => {
  if (hasChromeStorage()) await chrome.storage.local.clear();
  try {
    localStorage.clear();
  } catch {
    // Nothing stored there, or storage unavailable.
  }
};
