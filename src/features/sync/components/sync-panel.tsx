import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FestiveTree } from '@/components/ui/festive-garland';
import { LanguageToggle } from '@/components/ui/language-toggle';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { useI18n } from '@/hooks/use-i18n';
import {
  CavanAuthError,
  CavanHttpError,
  isExtensionContext,
} from '@/lib/cavan-client';
import type { Translate } from '@/lib/i18n';
import { SyncPausedError } from '@/lib/request-pacing';
import {
  acquireSyncLock,
  clearPartialSync,
  loadPartialSync,
  refreshSyncLock,
  releaseSyncLock,
  saveDataset,
} from '@/lib/storage';
import { formatErrorReport, logSyncEvent } from '@/lib/sync-log';
import type { Dataset } from '@/types/cavan';
import { formatDate, formatMonth, formatTime } from '@/utils/format';
import {
  collectDataset,
  hasUsablePartialSync,
  type SyncProgress,
} from '../collect';
import styles from './sync-panel.module.scss';

type SyncPanelProps = {
  /** Data from the previous update, if any. */
  dataset: Dataset | null;
  loaded?: boolean;
  onSynced: (dataset: Dataset) => void;
  onSyncingChange?: (syncing: boolean) => void;
};

class ConcurrentSyncError extends Error {
  constructor() {
    super('Another sync is already running');
    this.name = 'ConcurrentSyncError';
  }
}

const progressLabel = (progress: SyncProgress, t: Translate) => {
  switch (progress.step) {
    case 'connect':
      return t('progress.connect');
    case 'month':
      return t('progress.month', { month: formatMonth(progress.detail ?? '') });
    case 'history':
      return t('progress.history');
    case 'portfolio':
      return t('progress.portfolio');
    case 'shootList':
      return t('progress.shootList');
    case 'shoot':
      return t('progress.shoot', { title: progress.detail ?? '' });
  }
};

const errorMessage = (error: unknown, t: Translate) => {
  if (error instanceof ConcurrentSyncError) return t('sync.errorConcurrent');
  if (error instanceof CavanAuthError) return t('sync.errorAuth');
  if (error instanceof CavanHttpError) {
    return t('sync.errorHttp', { status: error.status });
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (/failed to fetch|networkerror|no tab with id|tab was closed/i.test(msg)) {
    return t('sync.errorNetwork');
  }
  return msg;
};

const formatDurationMs = (ms: number): string => {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

export const SyncPanel = ({
  dataset,
  loaded = true,
  onSynced,
  onSyncingChange,
}: SyncPanelProps) => {
  const { t } = useI18n();
  const syncedAt = dataset?.syncedAt ?? null;
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [paused, setPaused] = useState(false);
  const [hasPartial, setHasPartial] = useState(false);
  const [failedStep, setFailedStep] = useState<SyncProgress | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const canSync = isExtensionContext();

  useEffect(() => {
    let active = true;
    loadPartialSync()
      .then((p) => {
        if (active) setHasPartial(hasUsablePartialSync(p));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleSync = async (full: boolean, resume = false) => {
    setError(null);
    setPaused(false);
    setFailedStep(null);
    setCopied(false);

    const lockOwner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const acquired = await acquireSyncLock(lockOwner).catch(() => true);
    if (!acquired) {
      setError(new ConcurrentSyncError());
      return;
    }

    onSyncingChange?.(true);
    let lastStep = null as SyncProgress | null;
    logSyncEvent(
      resume ? 'resume sync' : full ? 'start full sync' : 'start sync'
    );

    const controller = new AbortController();
    abortRef.current = controller;
    const onProgressUpdate = (nextProgress: SyncProgress) => {
      if (lastStep?.step !== nextProgress.step) {
        logSyncEvent(
          `step=${nextProgress.step} (${nextProgress.done}/${nextProgress.total})`,
          nextProgress.step
        );
      }
      lastStep = nextProgress;
      setProgress(nextProgress);
      void refreshSyncLock(lockOwner);
    };

    try {
      const next = await collectDataset(onProgressUpdate, {
        previous: dataset,
        full,
        resume,
        signal: controller.signal,
      });
      await saveDataset(next);
      await clearPartialSync().catch(() => undefined);
      logSyncEvent(
        `sync complete: portfolio=${next.portfolio?.length ?? 0}, products=${next.products.length}, shoots=${next.shoots.length}`
      );
      setHasPartial(false);
      onSynced(next);
    } catch (e) {
      if (e instanceof SyncPausedError) {
        logSyncEvent('sync paused by user', lastStep?.step);
        const p = await loadPartialSync().catch(() => null);
        const usable = hasUsablePartialSync(p);
        setPaused(usable);
        setHasPartial(usable);
      } else {
        const errMsg = e instanceof Error ? e.message : String(e);
        logSyncEvent(`sync failed: ${errMsg}`, lastStep?.step);
        setFailedStep(lastStep);
        setError(e);
        const p = await loadPartialSync().catch(() => null);
        setHasPartial(hasUsablePartialSync(p));
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
      onSyncingChange?.(false);
      await releaseSyncLock(lockOwner).catch(() => undefined);
    }
  };

  const handlePause = () => {
    abortRef.current?.abort();
  };

  const handleCopyReport = async () => {
    const report = formatErrorReport({
      error,
      step: failedStep?.step,
      done: failedStep?.done,
      total: failedStep?.total,
      dataset,
    });
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard API may be blocked in restricted contexts.
    }
  };

  const etaMs =
    progress &&
    progress.avgRequestMs &&
    progress.total > progress.done &&
    progress.total > 1
      ? (progress.total - progress.done) * progress.avgRequestMs
      : null;

  const percent = progress
    ? Math.min(
        100,
        Math.round((progress.done / Math.max(1, progress.total)) * 100)
      )
    : 0;

  return (
    <section className={styles.syncPanel}>
      <div className={styles.syncPanel__row}>
        <h1 className={styles.syncPanel__title}>
          <FestiveTree />
          <span>{t('app.title')}</span>
        </h1>
        <div className={styles.syncPanel__controls}>
          <div className={styles.syncPanel__actions}>
            <LanguageToggle />
            <ThemeToggle />
            {dataset && (
              <Button
                variant="secondary"
                onClick={() => handleSync(true, false)}
                disabled={!!progress || !canSync || !loaded}
              >
                {t('sync.full')}
              </Button>
            )}
            <Button
              onClick={() => handleSync(false, hasPartial)}
              disabled={!!progress || !canSync || !loaded}
            >
              {progress
                ? t('sync.loading')
                : hasPartial
                  ? t('sync.resume')
                  : dataset
                    ? t('sync.quick')
                    : t('sync.first')}
            </Button>
            {progress && (
              <Button variant="secondary" onClick={handlePause}>
                {t('sync.pause')}
              </Button>
            )}
            {syncedAt && (
              <div
                className={styles.syncPanel__updated}
                title={t('sync.updatedAt', {
                  date: formatDate(syncedAt),
                  time: formatTime(syncedAt),
                })}
              >
                <span>{t('sync.updatedLabel')}</span>
                <span>{formatDate(syncedAt)}</span>
              </div>
            )}
          </div>
          {loaded && !syncedAt && (
            <p className={styles.syncPanel__meta}>{t('sync.noData')}</p>
          )}
        </div>
      </div>
      {!canSync && (
        <p className={styles.syncPanel__note}>{t('sync.extensionOnly')}</p>
      )}

      {progress && (
        <div className={styles.syncPanel__progress}>
          <div className={styles.syncPanel__progressLabel}>
            <span>{progressLabel(progress, t)}</span>
            <span>
              {progress.total > 1 && `${progress.done} / ${progress.total}`}
              {etaMs !== null &&
                ` · ${t('sync.eta', { time: formatDurationMs(etaMs) })}`}
            </span>
          </div>
          <div className={styles.syncPanel__bar}>
            <div
              className={styles.syncPanel__barFill}
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className={styles.syncPanel__note}>{t('sync.keepOpen')}</p>
        </div>
      )}

      {paused && !progress && (
        <p className={styles.syncPanel__paused}>{t('sync.paused')}</p>
      )}

      {error !== null && (
        <div role="alert" className={styles.syncPanel__error}>
          <p className={styles.syncPanel__errorText}>
            {errorMessage(error, t)}
          </p>
          <button
            type="button"
            className={styles.syncPanel__copyBtn}
            onClick={handleCopyReport}
          >
            {copied ? t('sync.reportCopied') : t('sync.copyReport')}
          </button>
        </div>
      )}
    </section>
  );
};
