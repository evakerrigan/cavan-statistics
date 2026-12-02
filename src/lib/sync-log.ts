import type { Dataset } from '@/types/cavan';

export type SyncLogEntry = {
  time: string;
  step?: string;
  message: string;
};

const MAX_LOG_ENTRIES = 40;
const entries: SyncLogEntry[] = [];

const timeNow = () => new Date().toTimeString().slice(0, 8);

export const logSyncEvent = (message: string, step?: string): void => {
  entries.push({
    time: timeNow(),
    step,
    message,
  });
  if (entries.length > MAX_LOG_ENTRIES) {
    entries.splice(0, entries.length - MAX_LOG_ENTRIES);
  }
};

export const getSyncLog = (): readonly SyncLogEntry[] => entries;

const getAppVersion = (): string => {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
      return chrome.runtime.getManifest().version;
    }
  } catch {
    // Ignore outside extension context.
  }
  return 'web';
};

export const formatErrorReport = (params: {
  error: unknown;
  step?: string;
  done?: number;
  total?: number;
  dataset?: Dataset | null;
}): string => {
  const { error, step, done, total, dataset } = params;
  const errName = error instanceof Error ? error.name : 'Error';
  const errMsg = error instanceof Error ? error.message : String(error);
  const status =
    error && typeof error === 'object' && 'status' in error
      ? (error as { status?: unknown }).status
      : undefined;

  const lines: string[] = [
    `Cavan Statistics v${getAppVersion()}`,
    `Time: ${new Date().toISOString()}`,
    `Lang: ${typeof navigator !== 'undefined' ? navigator.language : 'unknown'}`,
  ];

  if (step) {
    lines.push(
      `Step: ${step}${total !== undefined ? ` (${done ?? 0}/${total})` : ''}`
    );
  }
  lines.push(
    `Error: ${errName}${status !== undefined ? ` [${status}]` : ''}: ${errMsg}`
  );
  if (dataset) {
    lines.push(
      `Dataset: portfolio=${dataset.portfolio?.length ?? 0}, products=${dataset.products.length}, shoots=${dataset.shoots.length}, syncedAt=${dataset.syncedAt}`
    );
  }

  if (entries.length > 0) {
    lines.push('Recent log:');
    for (const e of entries.slice(-20)) {
      const prefix = [e.time, e.step].filter(Boolean).join(' ');
      lines.push(`  ${prefix}: ${e.message}`);
    }
  }

  return lines.join('\n');
};
