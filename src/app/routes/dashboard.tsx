import { useEffect, useState } from 'react';
import { StatsView } from '@/features/stats';
import { ClearData, SyncPanel } from '@/features/sync';
import { useI18n } from '@/hooks/use-i18n';
import { loadDataset } from '@/lib/storage';
import type { Dataset } from '@/types/cavan';
import styles from './dashboard.module.scss';

export const DashboardRoute = () => {
  const { t } = useI18n();
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    loadDataset()
      .then((stored) => {
        setDataset(stored);
      })
      .catch(() => undefined)
      .finally(() => {
        setLoaded(true);
      });
  }, []);

  return (
    <div className={styles.dashboard}>
      <SyncPanel
        dataset={dataset}
        loaded={loaded}
        onSynced={setDataset}
        onSyncingChange={setSyncing}
      />
      {loaded && dataset && <StatsView dataset={dataset} />}
      {loaded && dataset && <ClearData disabled={syncing} />}
      {loaded && !dataset && (
        <div className={styles.dashboard__empty}>
          <p>{t('dashboard.empty')}</p>
        </div>
      )}
    </div>
  );
};
