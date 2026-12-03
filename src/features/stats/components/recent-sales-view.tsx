import { type ReactNode, useMemo, useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { MOBILE_QUERY, useMediaQuery } from '@/hooks/use-media-query';
import { CAVAN_ORIGIN } from '@/lib/cavan-client';
import type { Dataset } from '@/types/cavan';
import { formatDate, formatMoney, formatMonth } from '@/utils/format';
import { type SortAccessors, useSort } from '../hooks/use-sort';
import { type Stats, UNMATCHED_KEY } from '../utils/aggregate';
import { buildRecentFeed, type RecentSaleEvent } from '../utils/recent-sales';
import { partnerLabel, shootTitle } from '../utils/shoot-labels';
import { CardStat, RevenueBox } from './card-stat';
import { MicroBadge } from './micro-badge';
import { Pagination, TABLE_PAGE_SIZE } from './pagination';
import { SortBar } from './sort-bar';
import { SortHeader } from './sort-header';
import { TableWrap } from './table-wrap';
import cardStyles from './cards.module.scss';
import photoStyles from './photos-table.module.scss';
import recentStyles from './recent-sales-view.module.scss';
import styles from './table.module.scss';

type RecentMode = 'feed' | 'top';

type RecentSalesViewProps = {
  mode: RecentMode;
  monthKey: string | null;
  recentStats: Stats;
  recentDataset: Dataset;
  renderTop?: (summary: ReactNode) => ReactNode;
};

export const RecentSalesView = ({
  mode,
  monthKey,
  recentStats,
  recentDataset,
  renderTop,
}: RecentSalesViewProps) => {
  const { t } = useI18n();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [page, setPage] = useState(1);

  const { events, totalRevenue, totalCount } = useMemo(
    () => buildRecentFeed(recentStats, recentDataset, monthKey),
    [recentStats, recentDataset, monthKey]
  );

  const shootTitles = useMemo(
    () => new Map(recentStats.shoots.map((s) => [s.key, shootTitle(s, t)])),
    [recentStats.shoots, t]
  );
  const titleOf = (ev: RecentSaleEvent) =>
    ev.product ? (shootTitles.get(ev.shootKey ?? UNMATCHED_KEY) ?? '—') : '—';

  const accessors = useMemo<SortAccessors<RecentSaleEvent>>(
    () => ({
      date: (e) => e.date,
      id: (e) => e.product?.id ?? '',
      shoot: (e) =>
        e.product ? (shootTitles.get(e.shootKey ?? UNMATCHED_KEY) ?? '') : '',
      partner: (e) => partnerLabel(e.partner, t),
      revenue: (e) => e.amount,
    }),
    [shootTitles, t]
  );

  const { sorted, sortKey, direction, toggle } = useSort(
    events,
    accessors,
    'date'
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
  const sortOptions = [
    { label: t('recent.col.date'), columnKey: 'date' },
    { label: t('col.revenue'), columnKey: 'revenue' },
    { label: t('recent.col.partner'), columnKey: 'partner' },
    { label: t('col.shoot'), columnKey: 'shoot' },
    { label: t('photos.col.photo'), columnKey: 'id' },
  ];

  const summaryNode = (
    <span className={recentStyles.summary}>
      <span>
        {monthKey
          ? t('recent.summaryMonth', { month: formatMonth(monthKey) })
          : t('recent.summaryLabel')}
      </span>
      <strong className={recentStyles.amount}>
        {formatMoney(totalRevenue)}
      </strong>
      <span>{t('recent.summarySales', { count: totalCount })}</span>
    </span>
  );

  if (mode === 'top') {
    return <>{renderTop?.(summaryNode)}</>;
  }

  return (
    <>
      <div className={recentStyles.header}>{summaryNode}</div>

      {mobile ? (
        <>
          <SortBar
            options={sortOptions}
            sortKey={sortKey}
            direction={direction}
            onSort={toggle}
          />
          {sorted.length === 0 && (
            <p className={styles.table__empty}>{t('recent.empty')}</p>
          )}
          <div className={cardStyles.cards}>
            {paged.map((ev) => (
              <article key={ev.id} className={cardStyles.card}>
                <div className={cardStyles.card__head}>
                  {ev.product?.thumbUrl ? (
                    <img
                      src={ev.product.thumbUrl}
                      alt=""
                      loading="lazy"
                      className={cardStyles.card__thumb}
                    />
                  ) : (
                    <div className={cardStyles.card__thumb} />
                  )}
                  <div className={cardStyles.card__titleWrap}>
                    <div className={cardStyles.card__title}>
                      {ev.product ? (
                        <>
                          <a
                            href={`${CAVAN_ORIGIN}/account/reporting/sales/product/${ev.product.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className={styles.table__link}
                          >
                            {ev.product.id}
                          </a>
                          {ev.collection === 'micro' && (
                            <>
                              {' '}
                              <MicroBadge />
                            </>
                          )}
                        </>
                      ) : (
                        t('recent.otherSale')
                      )}
                    </div>
                    <div className={cardStyles.card__subtitle}>
                      {ev.product
                        ? ev.product.headline || ev.product.fileName
                        : (ev.desc ?? formatDate(ev.date))}
                    </div>
                  </div>
                  <RevenueBox
                    label={t('col.revenue')}
                    value={formatMoney(ev.amount)}
                  />
                </div>
                <div className={cardStyles.card__stats}>
                  <CardStat
                    label={t('recent.col.date')}
                    value={formatDate(ev.date)}
                    highlighted={sortKey === 'date'}
                  />
                  <CardStat
                    label={t('col.shoot')}
                    value={titleOf(ev)}
                    highlighted={sortKey === 'shoot'}
                  />
                  <CardStat
                    label={t('recent.col.partner')}
                    value={partnerLabel(ev.partner, t)}
                    highlighted={sortKey === 'partner'}
                  />
                </div>
              </article>
            ))}
          </div>
          <Pagination
            page={currentPage}
            totalItems={sorted.length}
            onPageChange={setPage}
          />
        </>
      ) : (
        <>
          <TableWrap>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th
                    aria-label={t('col.preview')}
                    className={styles.table__pinned}
                  />
                  <SortHeader
                    label={t('recent.col.date')}
                    columnKey="date"
                    {...header}
                  />
                  <SortHeader
                    label={t('photos.col.photo')}
                    columnKey="id"
                    {...header}
                  />
                  <SortHeader
                    label={t('col.shoot')}
                    columnKey="shoot"
                    {...header}
                  />
                  <SortHeader
                    label={t('recent.col.partner')}
                    columnKey="partner"
                    {...header}
                  />
                  <SortHeader
                    label={t('col.revenue')}
                    columnKey="revenue"
                    numeric
                    className={styles.table__revenue}
                    {...header}
                  />
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={6} className={styles.table__empty}>
                      {t('recent.empty')}
                    </td>
                  </tr>
                )}
                {paged.map((ev) => (
                  <tr key={ev.id}>
                    <td className={styles.table__pinned}>
                      {ev.product?.thumbUrl ? (
                        <img
                          src={ev.product.thumbUrl}
                          alt=""
                          loading="lazy"
                          className={styles.table__thumb}
                        />
                      ) : (
                        <div className={styles.table__thumb} />
                      )}
                    </td>
                    <td className={styles.table__num}>{formatDate(ev.date)}</td>
                    <td
                      className={`${photoStyles.photoCell} ${styles.table__titleCell}`}
                    >
                      {ev.product ? (
                        <>
                          <a
                            href={`${CAVAN_ORIGIN}/account/reporting/sales/product/${ev.product.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className={`${styles.table__primary} ${styles.table__link}`}
                          >
                            {ev.product.id}
                          </a>{' '}
                          <span className={styles.table__secondary}>
                            {ev.product.fileName}
                          </span>
                          {ev.collection === 'micro' && <MicroBadge />}
                          <div className={styles.table__secondary}>
                            {ev.product.headline}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className={styles.table__primary}>
                            {t('recent.otherSale')}
                          </span>
                          {ev.desc && (
                            <div className={styles.table__secondary}>
                              {ev.desc}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td>{titleOf(ev)}</td>
                    <td>{partnerLabel(ev.partner, t)}</td>
                    <td
                      className={`${styles.table__num} ${styles.table__revenue}`}
                    >
                      {formatMoney(ev.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <Pagination
            page={currentPage}
            totalItems={sorted.length}
            onPageChange={setPage}
          />
        </>
      )}
    </>
  );
};
