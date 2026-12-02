import { useMemo } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { MOBILE_QUERY, useMediaQuery } from '@/hooks/use-media-query';
import type { PaymentHistoryItem } from '@/types/cavan';
import { formatDate, formatMoney } from '@/utils/format';
import { type SortAccessors, useSort } from '../hooks/use-sort';
import { CardStat, RevenueBox } from './card-stat';
import { SortBar } from './sort-bar';
import { SortHeader } from './sort-header';
import { TableWrap } from './table-wrap';
import cardStyles from './cards.module.scss';
import payoutStyles from './payouts-view.module.scss';
import styles from './table.module.scss';

type PayoutsViewProps = {
  totalEarned: number;
  balanceTotal?: number;
  pendingPayment?: number;
  paymentHistory?: PaymentHistoryItem[];
};

export const PayoutsView = ({
  totalEarned,
  balanceTotal,
  pendingPayment,
  paymentHistory,
}: PayoutsViewProps) => {
  const { t } = useI18n();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const rows = useMemo(() => paymentHistory ?? [], [paymentHistory]);

  const paidTotal = useMemo(
    () =>
      Math.round(rows.reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
    [rows]
  );

  const accessors = useMemo<SortAccessors<PaymentHistoryItem>>(
    () => ({
      date: (item) => item.date,
      status: (item) => item.status,
      method: (item) => item.method ?? '',
      amount: (item) => item.amount,
    }),
    []
  );

  const { sorted, sortKey, direction, toggle } = useSort(
    rows,
    accessors,
    'date'
  );

  const header = { sortKey, direction, onSort: toggle };
  const sortOptions = [
    { label: t('payouts.col.date'), columnKey: 'date' },
    { label: t('payouts.col.amount'), columnKey: 'amount' },
    { label: t('payouts.col.status'), columnKey: 'status' },
    { label: t('payouts.col.method'), columnKey: 'method' },
  ];

  return (
    <>
      <div className={payoutStyles.summary}>
        <div className={payoutStyles.tile}>
          <div className={payoutStyles.tile__label}>
            {t('payouts.totalEarned')}
          </div>
          <div
            className={`${payoutStyles.tile__value} ${payoutStyles.tile__hero}`}
          >
            {formatMoney(totalEarned)}
          </div>
        </div>
        <div className={`${payoutStyles.tile} ${payoutStyles.hidden}`}>
          <div className={payoutStyles.tile__label}>{t('payouts.balance')}</div>
          <div className={payoutStyles.tile__value}>
            {balanceTotal !== undefined ? formatMoney(balanceTotal) : '—'}
          </div>
        </div>
        <div className={payoutStyles.tile}>
          <div className={payoutStyles.tile__label}>{t('payouts.pending')}</div>
          <div className={payoutStyles.tile__value}>
            {pendingPayment !== undefined ? formatMoney(pendingPayment) : '—'}
          </div>
        </div>
        {paymentHistory !== undefined && (
          <div className={`${payoutStyles.tile} ${payoutStyles.hidden}`}>
            <div className={payoutStyles.tile__label}>
              {t('payouts.paidTotal')}
            </div>
            <div className={payoutStyles.tile__value}>
              {formatMoney(paidTotal)}
            </div>
          </div>
        )}
      </div>

      <div className={payoutStyles.hidden}>
        {paymentHistory === undefined ? (
          <p className={payoutStyles.notice}>{t('payouts.syncRequired')}</p>
        ) : mobile ? (
          <>
            <SortBar
              options={sortOptions}
              sortKey={sortKey}
              direction={direction}
              onSort={toggle}
            />
            {sorted.length === 0 && (
              <p className={styles.table__empty}>{t('payouts.empty')}</p>
            )}
            <div className={cardStyles.cards}>
              {sorted.map((item, idx) => (
                <article
                  key={`${item.date}-${item.amount}-${idx}`}
                  className={cardStyles.card}
                >
                  <div className={cardStyles.card__head}>
                    <div className={cardStyles.card__titleWrap}>
                      <div className={cardStyles.card__title}>
                        {formatDate(item.date)}
                      </div>
                      <div className={cardStyles.card__subtitle}>
                        {item.status || '—'}
                      </div>
                    </div>
                    <RevenueBox
                      label={t('payouts.col.amount')}
                      value={formatMoney(item.amount)}
                    />
                  </div>
                  {item.method && (
                    <div className={cardStyles.card__stats}>
                      <CardStat
                        label={t('payouts.col.method')}
                        value={item.method}
                        highlighted={sortKey === 'method'}
                      />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        ) : (
          <TableWrap>
            <table className={styles.table}>
              <thead>
                <tr>
                  <SortHeader
                    label={t('payouts.col.date')}
                    columnKey="date"
                    {...header}
                  />
                  <SortHeader
                    label={t('payouts.col.status')}
                    columnKey="status"
                    {...header}
                  />
                  <SortHeader
                    label={t('payouts.col.method')}
                    columnKey="method"
                    {...header}
                  />
                  <SortHeader
                    label={t('payouts.col.amount')}
                    columnKey="amount"
                    numeric
                    className={styles.table__revenue}
                    {...header}
                  />
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={4} className={styles.table__empty}>
                      {t('payouts.empty')}
                    </td>
                  </tr>
                )}
                {sorted.map((item, idx) => (
                  <tr key={`${item.date}-${item.amount}-${idx}`}>
                    <td className={styles.table__num}>
                      {formatDate(item.date)}
                    </td>
                    <td>{item.status || '—'}</td>
                    <td>{item.method || '—'}</td>
                    <td
                      className={`${styles.table__num} ${styles.table__revenue}`}
                    >
                      {formatMoney(item.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </div>
    </>
  );
};
