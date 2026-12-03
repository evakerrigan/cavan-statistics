import { Fragment, useMemo, useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import {
  COMPACT_QUERY,
  MOBILE_QUERY,
  useMediaQuery,
} from '@/hooks/use-media-query';
import type { ManualShoot } from '@/types/cavan';
import { formatDate, formatDuration, formatMoney } from '@/utils/format';
import type { ManualShootsUpdate } from '../hooks/use-manual-shoots';
import { type SortAccessors, useSort } from '../hooks/use-sort';
import type { ShootStat } from '../utils/aggregate';
import {
  isDensePartnerTable,
  partnerColumnCount,
} from '../utils/partner-columns';
import { shootSubtitle, shootTitle } from '../utils/shoot-labels';
import { ShootMicroBadge } from './micro-badge';
import { Pagination, TABLE_PAGE_SIZE } from './pagination';
import { PartnerCells, PartnerHeaders } from './partner-columns';
import { ShootCards } from './shoot-cards';
import { ShootDetails } from './shoot-details';
import { SortHeader, StackedSortHeader } from './sort-header';
import { StackRow } from './stack-row';
import { TableWrap } from './table-wrap';
import styles from './table.module.scss';
import shootStyles from './shoots-table.module.scss';

type ShootsTableProps = {
  shoots: ShootStat[];
  partners: string[];
  manualShoots: ManualShoot[];
  onManualShootsChange: (update: ManualShootsUpdate) => void;
  onRenameShoot: (key: string, title: string) => void;
  onMergeShoot: (source: string, target: string) => void;
  onUnmergeShoot: (source: string) => void;
};

export const ShootsTable = ({
  shoots,
  partners,
  manualShoots,
  onManualShootsChange,
  onRenameShoot,
  onMergeShoot,
  onUnmergeShoot,
}: ShootsTableProps) => {
  const { t } = useI18n();
  const compact = useMediaQuery(COMPACT_QUERY);
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const accessors = useMemo<SortAccessors<ShootStat>>(
    () => ({
      title: (s) => shootTitle(s, t),
      createdAt: (s) => s.createdAt ?? '',
      onSale: (s) =>
        s.publishedAt
          ? Date.now() - new Date(s.publishedAt.slice(0, 10)).getTime()
          : -1,
      published: (s) => s.publishedCount ?? -1,
      sold: (s) => s.photos.length,
      sales: (s) => s.salesCount,
      revenue: (s) => s.revenue,
      perPhoto: (s) => s.revenuePerPhoto ?? -1,
      ...Object.fromEntries(
        partners.map((p) => [
          `partner:${p}`,
          (s: ShootStat) => s.byPartner[p] ?? 0,
        ])
      ),
    }),
    [partners, t]
  );
  const { sorted, sortKey, direction, toggle } = useSort(
    shoots,
    accessors,
    'revenue'
  );
  const totalPages = Math.max(1, Math.ceil(sorted.length / TABLE_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = useMemo(
    () =>
      sorted.slice(
        (currentPage - 1) * TABLE_PAGE_SIZE,
        currentPage * TABLE_PAGE_SIZE
      ),
    [sorted, currentPage]
  );
  const header = { sortKey, direction, onSort: toggle };
  const columnCount = 7 + partnerColumnCount(partners, compact);

  if (mobile) {
    return (
      <>
        <ShootCards
          shoots={paged}
          allShoots={shoots}
          partners={partners}
          manualShoots={manualShoots}
          onManualShootsChange={onManualShootsChange}
          onRenameShoot={onRenameShoot}
          onMergeShoot={onMergeShoot}
          onUnmergeShoot={onUnmergeShoot}
          {...header}
        />
        <Pagination
          page={currentPage}
          totalItems={sorted.length}
          onPageChange={setPage}
        />
      </>
    );
  }

  return (
    <>
      <TableWrap>
        <table
          className={`${styles.table} ${isDensePartnerTable(partners, compact) ? styles.table__dense : ''}`}
        >
          <thead>
            <tr>
              <th
                aria-label={t('col.preview')}
                className={styles.table__pinned}
              />
              <SortHeader
                label={t('col.shoot')}
                columnKey="title"
                {...header}
              />
              <StackedSortHeader
                columns={[
                  { label: t('shoots.col.created'), columnKey: 'createdAt' },
                  { label: t('shoots.col.onSale'), columnKey: 'onSale' },
                ]}
                className={styles.table__compact}
                {...header}
              />
              <StackedSortHeader
                columns={[
                  {
                    label: t(
                      compact
                        ? 'shoots.col.publishedShort'
                        : 'shoots.col.published'
                    ),
                    columnKey: 'published',
                  },
                  {
                    label: t(
                      compact ? 'shoots.col.soldShort' : 'shoots.col.sold'
                    ),
                    columnKey: 'sold',
                  },
                ]}
                numeric
                {...header}
              />
              <SortHeader
                label={t('col.sales')}
                columnKey="sales"
                numeric
                {...header}
              />
              <SortHeader
                label={t('col.revenue')}
                columnKey="revenue"
                numeric
                className={styles.table__revenue}
                {...header}
              />
              <SortHeader
                label={t('shoots.col.perPhoto')}
                columnKey="perPhoto"
                numeric
                {...header}
              />
              <PartnerHeaders
                partners={partners}
                compact={compact}
                {...header}
              />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={columnCount} className={styles.table__empty}>
                  {t('shoots.empty')}
                </td>
              </tr>
            )}
            {paged.map((shoot) => {
              const key = shoot.key;
              const isOpen = openKey === key;
              return (
                <Fragment key={key}>
                  <tr
                    className={styles.table__clickable}
                    onClick={() => setOpenKey(isOpen ? null : key)}
                    aria-expanded={isOpen}
                  >
                    <td className={styles.table__pinned}>
                      {shoot.thumbUrl ? (
                        <img
                          src={shoot.thumbUrl}
                          alt=""
                          loading="lazy"
                          className={`${styles.table__thumb} ${shoot.photos.length ? '' : styles.table__thumbUnsold}`}
                        />
                      ) : (
                        <div className={styles.table__thumb} />
                      )}
                    </td>
                    <td className={styles.table__titleCell}>
                      <div className={styles.table__primary}>
                        {shootTitle(shoot, t)}
                        {shoot.kind === 'manual' && (
                          <span className={shootStyles.manualBadge}>
                            {t('shoots.badgeManual')}
                          </span>
                        )}
                        <ShootMicroBadge shoot={shoot} />
                      </div>
                      <div className={styles.table__secondary}>
                        {shootSubtitle(shoot, t)}
                      </div>
                    </td>
                    <td className={styles.table__compact}>
                      <div className={styles.table__stack}>
                        <span>{formatDate(shoot.createdAt)}</span>
                        <span>{formatDuration(shoot.publishedAt)}</span>
                      </div>
                    </td>
                    <td className={styles.table__num}>
                      <div className={styles.table__pairs}>
                        <StackRow
                          label={t('shoots.pair.published')}
                          value={shoot.publishedCount ?? '—'}
                        />
                        <StackRow
                          label={t('shoots.pair.sold')}
                          value={shoot.photos.length}
                        />
                      </div>
                    </td>
                    <td className={styles.table__num}>{shoot.salesCount}</td>
                    <td
                      className={`${styles.table__num} ${styles.table__revenue}`}
                    >
                      {formatMoney(shoot.revenue)}
                    </td>
                    <td className={styles.table__num}>
                      {shoot.revenuePerPhoto === null
                        ? '—'
                        : formatMoney(shoot.revenuePerPhoto)}
                    </td>
                    <PartnerCells
                      partners={partners}
                      byPartner={shoot.byPartner}
                      compact={compact}
                      sortKey={sortKey}
                    />
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={columnCount} className={shootStyles.details}>
                        <ShootDetails
                          shoot={shoot}
                          manualShoots={manualShoots}
                          onManualShootsChange={onManualShootsChange}
                          onRenameShoot={onRenameShoot}
                          shoots={shoots}
                          onMergeShoot={onMergeShoot}
                          onUnmergeShoot={onUnmergeShoot}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <Pagination
        page={currentPage}
        totalItems={sorted.length}
        onPageChange={setPage}
      />
    </>
  );
};
