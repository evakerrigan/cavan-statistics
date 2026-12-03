import { useMemo, useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import type { MessageKey } from '@/lib/i18n';
import type { Dataset } from '@/types/cavan';
import { formatDate, formatMoney, formatPercent } from '@/utils/format';
import { useManualShoots } from '../hooks/use-manual-shoots';
import { useShootMerges } from '../hooks/use-shoot-merges';
import { useShootTitles } from '../hooks/use-shoot-titles';
import { buildStats } from '../utils/aggregate';
import { filterDatasetByMonth, latestReportMonth } from '../utils/recent-sales';
import { partnerLabel } from '../utils/shoot-labels';
import { CollectionRows } from './collection-rows';
import { MonthsView } from './months-view';
import { PhotosTable } from './photos-table';
import { RecentSalesView } from './recent-sales-view';
import { ShootsTable } from './shoots-table';
import styles from './stats-view.module.scss';
import { YearsView } from './years-view';

type StatsViewProps = {
  dataset: Dataset;
};

const TABS: {
  id: 'shoots' | 'photos' | 'months' | 'years' | 'recentTop' | 'recentFeed';
  label: MessageKey;
}[] = [
  { id: 'shoots', label: 'tabs.shoots' },
  { id: 'photos', label: 'tabs.photos' },
  { id: 'months', label: 'tabs.months' },
  { id: 'years', label: 'tabs.years' },
  { id: 'recentTop', label: 'tabs.recentTop' },
  { id: 'recentFeed', label: 'tabs.recentFeed' },
];

type TabId = (typeof TABS)[number]['id'];

export const StatsView = ({ dataset }: StatsViewProps) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>('shoots');
  const manual = useManualShoots();
  const titles = useShootTitles();
  const merges = useShootMerges();
  const stats = useMemo(
    () => buildStats(dataset, manual.value, titles.value, merges.value),
    [dataset, manual.value, titles.value, merges.value]
  );
  const latestMonth = useMemo(() => latestReportMonth(dataset), [dataset]);
  const recentDataset = useMemo(
    () => filterDatasetByMonth(dataset, latestMonth),
    [dataset, latestMonth]
  );
  const recentStats = useMemo(
    () => buildStats(recentDataset, manual.value, titles.value, merges.value),
    [recentDataset, manual.value, titles.value, merges.value]
  );
  const ready = manual.ready && titles.ready && merges.ready;

  const renameShoot = (key: string, title: string) =>
    titles.update((current) => {
      const next = { ...current };
      if (title) next[key] = title;
      else delete next[key];
      return next;
    });

  // Wait for the user's own shoots, so «No shoot» doesn't flash on load.
  if (!ready) return null;

  const missing = Math.round((stats.cavanTotal - stats.revenue) * 100) / 100;
  const matchedShoots = stats.shoots.filter((s) => s.kind !== 'unmatched');
  const unmatched = stats.shoots.find((s) => s.kind === 'unmatched');
  const subStats = dataset.submissionStats;
  const totalSubmitted = subStats ? subStats.submitted : 0;
  const sinceDate =
    subStats?.sinceDate ??
    dataset.shoots.reduce<string | null>((min, s) => {
      const day = s.createdAt?.slice(0, 10);
      return day && (!min || day < min) ? day : min;
    }, null);

  return (
    <div className={styles.stats}>
      <h2 className={styles.sectionTitle}>{t('stats.overviewTitle')}</h2>
      <div className={styles.tiles}>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.earned')}</div>
          <div className={`${styles.tile__value} ${styles.tile__hero}`}>
            {formatMoney(stats.revenue)}
          </div>
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.sales')}</div>
          <div className={styles.tile__value}>{stats.salesCount}</div>
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.soldPhotos')}</div>
          <div className={styles.tile__value}>
            {stats.soldPhotos}
            <span className={styles.tile__of}>
              {' '}
              {t('stats.of', { n: stats.publishedPhotos })}
            </span>
          </div>
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.shoots')}</div>
          <div className={styles.tile__value}>{matchedShoots.length}</div>
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.perSold')}</div>
          <div className={styles.tile__value}>
            {stats.revenuePerSoldPhoto === null
              ? '—'
              : formatMoney(stats.revenuePerSoldPhoto)}
          </div>
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.perPortfolio')}</div>
          <div className={styles.tile__value}>
            {stats.revenuePerPortfolioPhoto === null
              ? '—'
              : formatMoney(stats.revenuePerPortfolioPhoto)}
          </div>
        </div>
        <div
          className={styles.tile}
          title={
            subStats && totalSubmitted > 0
              ? sinceDate
                ? t('stats.acceptanceHintSince', {
                    shoots: subStats.shoots,
                    submitted: subStats.submitted,
                    accepted: subStats.accepted,
                    micro: subStats.micro ?? 0,
                    rejected: subStats.rejected,
                    date: formatDate(sinceDate),
                  })
                : t('stats.acceptanceHint', {
                    shoots: subStats.shoots,
                    submitted: subStats.submitted,
                    accepted: subStats.accepted,
                    micro: subStats.micro ?? 0,
                    rejected: subStats.rejected,
                  })
              : undefined
          }
        >
          <div className={styles.tile__label}>{t('stats.acceptanceRate')}</div>
          <div className={styles.tile__value}>
            {subStats && totalSubmitted > 0
              ? formatPercent(subStats.accepted / totalSubmitted)
              : '—'}
          </div>
          {subStats && totalSubmitted > 0 && (
            <div className={styles.tile__sub}>
              {sinceDate
                ? t('stats.acceptanceSubSince', {
                    accepted: subStats.accepted,
                    total: totalSubmitted,
                    date: formatDate(sinceDate),
                  })
                : t('stats.acceptanceSub', {
                    accepted: subStats.accepted,
                    total: totalSubmitted,
                  })}
            </div>
          )}
        </div>
        <div className={styles.tile}>
          <div className={styles.tile__label}>{t('stats.pendingPayout')}</div>
          <div className={styles.tile__value}>
            {dataset.pendingPayment === undefined
              ? '—'
              : formatMoney(dataset.pendingPayment)}
          </div>
        </div>
      </div>
      <CollectionRows collections={stats.collections} />
      {stats.collections.length > 0 &&
        stats.unknownCollection.revenue >= 0.01 && (
          <p className={styles.notice}>
            {t('stats.unknownCollection', {
              count: stats.unknownCollection.salesCount,
              amount: formatMoney(stats.unknownCollection.revenue),
            })}
          </p>
        )}

      <h2 className={styles.sectionTitle}>{t('stats.partnersTitle')}</h2>
      <div className={styles.tiles}>
        {stats.partners.map((p) => (
          <div key={p} className={styles.tile}>
            <div className={styles.tile__label}>{partnerLabel(p, t)}</div>
            <div className={styles.tile__value}>
              {formatMoney(
                stats.months.reduce((sum, m) => sum + (m.byPartner[p] ?? 0), 0)
              )}
            </div>
          </div>
        ))}
      </div>

      {Math.abs(missing) >= 0.01 && (
        <p className={styles.notice}>
          {t('stats.mismatch', {
            total: formatMoney(stats.cavanTotal),
            collected: formatMoney(stats.revenue),
            diff: formatMoney(missing),
          })}
        </p>
      )}
      {unmatched && (
        <p className={styles.notice}>
          {t('stats.unmatched', {
            count: unmatched.photos.length,
            amount: formatMoney(unmatched.revenue),
          })}
        </p>
      )}

      <div className={styles.tabs} role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`${styles.tab} ${tab === item.id ? styles.tabActive : ''}`}
            onClick={() => setTab(item.id)}
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      {tab === 'shoots' && (
        <ShootsTable
          shoots={stats.shoots}
          partners={stats.partners}
          manualShoots={manual.value}
          onManualShootsChange={manual.update}
          onRenameShoot={renameShoot}
          onMergeShoot={merges.merge}
          onUnmergeShoot={merges.unmerge}
        />
      )}
      {tab === 'photos' && (
        <PhotosTable
          photos={stats.photos}
          shoots={stats.shoots}
          partners={stats.partners}
        />
      )}
      {tab === 'months' && (
        <MonthsView
          months={stats.months}
          partners={stats.partners}
          portfolioDates={stats.portfolioDates}
        />
      )}
      {tab === 'years' && <YearsView shoots={stats.shoots} />}
      {tab === 'recentTop' && (
        <RecentSalesView
          mode="top"
          monthKey={latestMonth}
          recentStats={recentStats}
          recentDataset={recentDataset}
          renderTop={(summary) => (
            <PhotosTable
              photos={recentStats.photos}
              shoots={recentStats.shoots}
              partners={recentStats.partners}
              toolbarEnd={summary}
              emptyText={t('recent.empty')}
            />
          )}
        />
      )}
      {tab === 'recentFeed' && (
        <RecentSalesView
          mode="feed"
          monthKey={latestMonth}
          recentStats={recentStats}
          recentDataset={recentDataset}
        />
      )}
    </div>
  );
};
