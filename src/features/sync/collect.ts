import { type CavanSession, openCavanSession } from '@/lib/cavan-client';
import {
  avgDelayMs,
  CAVAN_REQUEST_DELAY,
  type SessionOptions,
  throwIfAborted,
} from '@/lib/request-pacing';
import {
  clearPartialSync,
  loadPartialSync,
  savePartialSync,
} from '@/lib/storage';
import { logSyncEvent } from '@/lib/sync-log';
import type {
  Dataset,
  MonthSales,
  PortfolioItem,
  Product,
  Sale,
  Shoot,
  SubmissionStats,
} from '@/types/cavan';
import { saleKey } from '@/utils/sales';
import {
  type AccountStats,
  type BatchSummary,
  fetchAccountStats,
  fetchCompletedBatchPage,
  fetchMonthSales,
  fetchPortfolioPage,
  fetchProductHistory,
  fetchSalesOverview,
  fetchShoot,
} from './api/cavan-api';

export type SyncStep =
  | 'connect'
  | 'month'
  | 'history'
  | 'portfolio'
  | 'shootList'
  | 'shoot';

export type SyncProgress = {
  step: SyncStep;
  /** `YYYY-MM` for `month`, the shoot title for `shoot`. */
  detail?: string;
  done: number;
  total: number;
  /** Average milliseconds per request for ETA calculation. */
  avgRequestMs?: number;
};

type OnProgress = (progress: SyncProgress) => void;
type YearMonth = { year: number; month: number };

// How far back a full update may go at most.
const MAX_MONTHS = 180;
// On a quick update these recent months are always fetched again: Cavan may
// still add or correct sales in them.
const RECENT_MONTHS = 3;
const CHECKPOINT_EVERY = 10;
const PARTIAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CAVAN_AVG_REQ_MS = avgDelayMs(CAVAN_REQUEST_DELAY) + 350;

type CavanPartialSync = {
  updatedAt: number;
  full: boolean;
  overview?: { total: number; downloads: number };
  accountStats?: AccountStats;
  photographerId?: number | null;
  portfolioComplete?: boolean;
  portfolioLastPage?: number;
  portfolioPagesDone: number[];
  portfolioByPage?: Record<number, PortfolioItem[]>;
  portfolioItems: PortfolioItem[];
  monthsComplete?: boolean;
  monthsByKey: Record<string, MonthSales>;
  monthsDoneKeys: string[];
  changedProductIds?: number[];
  productsComplete?: boolean;
  productsDoneIds: number[];
  fetchedProducts: Product[];
  batchSummaries?: BatchSummary[];
  shootsDoneIds: number[];
  fetchedShoots: Shoot[];
};

const emptyPartial = (full: boolean): CavanPartialSync => ({
  updatedAt: Date.now(),
  full,
  portfolioPagesDone: [],
  portfolioByPage: {},
  portfolioItems: [],
  monthsByKey: {},
  monthsDoneKeys: [],
  productsDoneIds: [],
  fetchedProducts: [],
  shootsDoneIds: [],
  fetchedShoots: [],
});

const hasProgress = (partial: Partial<CavanPartialSync>): boolean =>
  (partial.portfolioPagesDone?.length ?? 0) > 0 ||
  (partial.monthsDoneKeys?.length ?? 0) > 0 ||
  (partial.productsDoneIds?.length ?? 0) > 0 ||
  (partial.shootsDoneIds?.length ?? 0) > 0 ||
  Boolean(partial.batchSummaries) ||
  Boolean(partial.overview);

export const hasUsablePartialSync = (raw: unknown): boolean => {
  if (!raw || typeof raw !== 'object') return false;
  const partial = raw as Partial<CavanPartialSync>;
  if (typeof partial.updatedAt !== 'number') return false;
  if (Date.now() - partial.updatedAt >= PARTIAL_TTL_MS) return false;
  return hasProgress(partial);
};

const flattenPortfolioPages = (
  byPage: Record<number, PortfolioItem[]>
): PortfolioItem[] => {
  const seen = new Set<number>();
  const items: PortfolioItem[] = [];
  const pages = Object.keys(byPage)
    .map(Number)
    .sort((a, b) => a - b);
  for (const page of pages) {
    for (const item of byPage[page] ?? []) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
};

const createEtaEstimator = () => {
  let totalMs = CAVAN_AVG_REQ_MS * 2;
  let count = 2;
  return {
    avgMs: () => Math.round(totalMs / count),
    record: (ms: number) => {
      if (ms > 100 && ms < 30_000) {
        totalMs += ms;
        count += 1;
      }
    },
  };
};

const monthsBack = (count: number): YearMonth[] => {
  const d = new Date();
  d.setDate(1);
  const list: YearMonth[] = [];
  for (let i = 0; i < count; i++) {
    list.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
    d.setMonth(d.getMonth() - 1);
  }
  return list;
};

const monthIndex = ({ year, month }: YearMonth) => year * 12 + month - 1;

const sumMonths = (months: MonthSales[]) =>
  Math.round(months.reduce((sum, m) => sum + m.total, 0) * 100) / 100;

const monthKey = ({ year, month }: YearMonth) =>
  `${year}-${String(month).padStart(2, '0')}`;

/** Fetches the given months; months with no sales are dropped. */
const fetchMonths = async (
  session: CavanSession,
  calendar: YearMonth[],
  partial: CavanPartialSync,
  onProgress: OnProgress,
  eta: ReturnType<typeof createEtaEstimator>,
  checkpoint: () => Promise<void>
) => {
  const doneSet = new Set(partial.monthsDoneKeys);
  const months: MonthSales[] = [];
  let sinceSave = 0;

  for (let i = 0; i < calendar.length; i++) {
    const key = monthKey(calendar[i]);
    if (doneSet.has(key)) {
      const saved = partial.monthsByKey[key];
      if (saved && saved.items.length) months.push(saved);
      continue;
    }

    onProgress({
      step: 'month',
      detail: key,
      done: i,
      total: calendar.length,
      avgRequestMs: eta.avgMs(),
    });
    const t0 = Date.now();
    const { year, month } = calendar[i];
    const sales = await fetchMonthSales(session, year, month);
    eta.record(Date.now() - t0);

    doneSet.add(key);
    partial.monthsDoneKeys.push(key);
    if (sales.items.length) {
      months.push(sales);
      partial.monthsByKey[key] = sales;
    }
    sinceSave += 1;
    if (sinceSave >= CHECKPOINT_EVERY) {
      sinceSave = 0;
      await checkpoint();
    }
  }
  return months;
};

/**
 * Every month from now back to the contributor's first upload — and further
 * only while the sales don't yet add up to Cavan's lifetime total (sales of
 * images deleted since). New contributors thus don't wait for years of empty
 * months.
 */
const fetchAllMonths = async (
  session: CavanSession,
  lifetimeTotal: number,
  firstUpload: YearMonth | null,
  partial: CavanPartialSync,
  onProgress: OnProgress,
  eta: ReturnType<typeof createEtaEstimator>,
  checkpoint: () => Promise<void>
) => {
  const doneSet = new Set(partial.monthsDoneKeys);
  const months: MonthSales[] = [];
  let total = 0;
  const calendar = monthsBack(MAX_MONTHS);
  const now = monthIndex(calendar[0]);
  const expected = firstUpload ? now - monthIndex(firstUpload) + 1 : 1;
  let sinceSave = 0;

  for (let i = 0; i < calendar.length; i++) {
    const beforeFirstUpload =
      !firstUpload || monthIndex(calendar[i]) < monthIndex(firstUpload);
    if (beforeFirstUpload && total >= lifetimeTotal - 0.01) break;

    const key = monthKey(calendar[i]);
    if (doneSet.has(key)) {
      const saved = partial.monthsByKey[key];
      if (saved) {
        if (saved.items.length) months.push(saved);
        total += saved.total;
      }
      continue;
    }

    onProgress({
      step: 'month',
      detail: key,
      done: i,
      total: Math.max(expected, i + 1),
      avgRequestMs: eta.avgMs(),
    });
    const t0 = Date.now();
    const { year, month } = calendar[i];
    const sales = await fetchMonthSales(session, year, month);
    eta.record(Date.now() - t0);

    doneSet.add(key);
    partial.monthsDoneKeys.push(key);
    if (sales.items.length) {
      months.push(sales);
      partial.monthsByKey[key] = sales;
    }
    total += sales.total;
    sinceSave += 1;
    if (sinceSave >= CHECKPOINT_EVERY) {
      sinceSave = 0;
      await checkpoint();
    }
  }
  return months;
};

const productIdsIn = (months: MonthSales[]) => [
  ...new Set(
    months.flatMap((m) =>
      m.items.flatMap((item) => (item.productId ? [item.productId] : []))
    )
  ),
];

/**
 * Keeps what an earlier update knew (e.g. while the account was on Pro):
 * partners for sales that the fresh history doesn't name one for — without
 * Pro, Cavan sends none — and sales the fresh history doesn't list at all,
 * so they still count as known rather than «Free».
 */
const keepKnownPartners = (fresh: Product, previous?: Product): Product => {
  const known = [...(previous?.sales ?? [])];
  if (!known.length) return fresh;
  const takeKnown = (sale: Sale) => {
    const key = saleKey(sale.date, sale.amount);
    const index = known.findIndex((k) => saleKey(k.date, k.amount) === key);
    return index < 0 ? null : known.splice(index, 1)[0];
  };
  const sales = fresh.sales.map((sale) => {
    const match = takeKnown(sale);
    return sale.partner || !match ? sale : { ...sale, partner: match.partner };
  });
  return { ...fresh, sales: [...sales, ...known] };
};

export type CollectOptions = SessionOptions & {
  /** Data from the previous update; enables a quick update. */
  previous: Dataset | null;
  /** Download everything again, ignoring `previous`. */
  full?: boolean;
  /** Resume a previously paused/interrupted sync if available. */
  resume?: boolean;
};

/**
 * Downloads sales and shoots from Cavan. Requests go one at a time with a
 * pause between them to stay gentle on the site.
 *
 * With previous data, only what can have changed is fetched again: recent
 * months, the history of images sold in them, and new or changed
 * submissions. If the months then no longer add up to Cavan's lifetime
 * total, it falls back to a full update.
 */
export const collectDataset = async (
  onProgress: OnProgress,
  { previous, full: forceFull = false, resume = false, signal }: CollectOptions
): Promise<Dataset> => {
  const eta = createEtaEstimator();

  let partial: CavanPartialSync | null = null;
  if (resume) {
    const saved = await loadPartialSync<CavanPartialSync>();
    if (hasUsablePartialSync(saved)) {
      partial = saved;
    }
  } else {
    await clearPartialSync();
  }

  onProgress({ step: 'connect', done: 0, total: 1 });
  const session = await openCavanSession({ signal });

  let activePartial = partial ?? emptyPartial(forceFull || !previous);
  const checkpoint = async () => {
    if (!hasProgress(activePartial)) return;
    activePartial.updatedAt = Date.now();
    await savePartialSync(activePartial);
  };

  try {
    throwIfAborted(signal);
    const currentPhotographerId = await session.photographerId();

    if (
      partial &&
      partial.photographerId != null &&
      currentPhotographerId != null &&
      partial.photographerId !== currentPhotographerId
    ) {
      logSyncEvent(
        'account changed since pause, discarding partial sync',
        'connect'
      );
      await clearPartialSync();
      partial = null;
      activePartial = emptyPartial(forceFull || !previous);
    }

    let effectivePrevious = previous;
    if (
      effectivePrevious &&
      effectivePrevious.photographerId != null &&
      currentPhotographerId != null &&
      effectivePrevious.photographerId !== currentPhotographerId
    ) {
      logSyncEvent(
        'account changed since last sync, running full sync',
        'connect'
      );
      effectivePrevious = null;
    }

    let full = partial ? partial.full : forceFull || !effectivePrevious;
    activePartial.full = full;
    activePartial.photographerId = currentPhotographerId;

    const overview =
      activePartial.overview ?? (await fetchSalesOverview(session));
    activePartial.overview = overview;

    const accountStats =
      activePartial.accountStats ?? (await fetchAccountStats(session));
    activePartial.accountStats = accountStats;
    const { portfolioSize } = accountStats;

    // 1. The whole portfolio: links every image to its Cavan shoot, and its
    // oldest image tells where the sales history starts. Always fetched
    // again — it is only a few requests and catches new uploads.
    const photographerId = currentPhotographerId;

    if (!activePartial.portfolioComplete) {
      const byPage: Record<number, PortfolioItem[]> = {
        ...(activePartial.portfolioByPage ?? {}),
      };
      const donePages = new Set(activePartial.portfolioPagesDone);
      let portfolioPages = activePartial.portfolioLastPage ?? 1;

      // On resume, re-check page 1 to detect new uploads shifting pages, and
      // re-fetch the highest previously saved page in case it grew.
      if (donePages.size > 0) {
        onProgress({
          step: 'portfolio',
          done: 0,
          total: portfolioPages,
          avgRequestMs: eta.avgMs(),
        });
        const t0 = Date.now();
        const page1 = await fetchPortfolioPage(session, 1, photographerId);
        eta.record(Date.now() - t0);

        const prevPage1 = byPage[1];
        const page1Changed =
          !prevPage1 ||
          page1.lastPage !== portfolioPages ||
          page1.items.length !== prevPage1.length ||
          page1.items.some((item, idx) => prevPage1[idx]?.id !== item.id);

        if (page1Changed) {
          donePages.clear();
          for (const key of Object.keys(byPage)) delete byPage[Number(key)];
          activePartial.portfolioPagesDone = [];
        } else {
          const maxDonePage = Math.max(...donePages);
          if (maxDonePage > 1) {
            donePages.delete(maxDonePage);
            activePartial.portfolioPagesDone = [...donePages];
          }
        }

        portfolioPages = page1.lastPage;
        activePartial.portfolioLastPage = portfolioPages;
        byPage[1] = page1.items;
        if (!donePages.has(1)) {
          donePages.add(1);
          activePartial.portfolioPagesDone.push(1);
        }
        activePartial.portfolioByPage = byPage;
        activePartial.portfolioItems = flattenPortfolioPages(byPage);
      }

      let sinceSave = 0;

      for (let page = 1; page <= portfolioPages; page++) {
        if (donePages.has(page)) continue;
        onProgress({
          step: 'portfolio',
          done: donePages.size,
          total: portfolioPages,
          avgRequestMs: eta.avgMs(),
        });
        const t0 = Date.now();
        const result = await fetchPortfolioPage(session, page, photographerId);
        eta.record(Date.now() - t0);

        portfolioPages = result.lastPage;
        activePartial.portfolioLastPage = portfolioPages;
        byPage[page] = result.items;
        if (!donePages.has(page)) {
          donePages.add(page);
          activePartial.portfolioPagesDone.push(page);
        }
        activePartial.portfolioByPage = byPage;
        activePartial.portfolioItems = flattenPortfolioPages(byPage);

        sinceSave += 1;
        if (sinceSave >= CHECKPOINT_EVERY) {
          sinceSave = 0;
          await checkpoint();
        }
      }
      activePartial.portfolioComplete = true;
      await checkpoint();
    }

    const portfolio = activePartial.portfolioItems;
    const firstUploadDate = portfolio.reduce<string | null>(
      (min, item) => (!min || item.createdAt < min ? item.createdAt : min),
      null
    );
    const firstUpload: YearMonth | null = firstUploadDate
      ? {
          year: Number(firstUploadDate.slice(0, 4)),
          month: Number(firstUploadDate.slice(5, 7)),
        }
      : null;

    // 2. Monthly sales.
    let months: MonthSales[];
    let changedProductIds: number[];
    if (activePartial.monthsComplete && activePartial.changedProductIds) {
      months = Object.values(activePartial.monthsByKey);
      changedProductIds = activePartial.changedProductIds;
    } else if (full || !effectivePrevious) {
      months = await fetchAllMonths(
        session,
        overview.total,
        firstUpload,
        activePartial,
        onProgress,
        eta,
        checkpoint
      );
      changedProductIds = productIdsIn(months);
      activePartial.monthsComplete = true;
      activePartial.changedProductIds = changedProductIds;
      await checkpoint();
    } else {
      // Recent months, plus every month since the previous update.
      const since = new Date(effectivePrevious.syncedAt);
      const elapsed =
        monthIndex(monthsBack(1)[0]) -
        monthIndex({ year: since.getFullYear(), month: since.getMonth() + 1 });
      const calendar = monthsBack(
        Math.min(MAX_MONTHS, Math.max(0, elapsed) + RECENT_MONTHS)
      );
      const fresh = await fetchMonths(
        session,
        calendar,
        activePartial,
        onProgress,
        eta,
        checkpoint
      );
      const refetched = new Set(calendar.map(monthIndex));
      months = [
        ...effectivePrevious.months.filter(
          (m) => !refetched.has(monthIndex(m))
        ),
        ...fresh,
      ];
      changedProductIds = productIdsIn(fresh);

      if (Math.abs(sumMonths(months) - overview.total) >= 0.01) {
        // Older sales were changed on Cavan's side: start over.
        logSyncEvent(
          'month total mismatch, falling back to full sync',
          'month'
        );
        full = true;
        activePartial.full = true;
        activePartial.monthsDoneKeys = [];
        activePartial.monthsByKey = {};
        months = await fetchAllMonths(
          session,
          overview.total,
          firstUpload,
          activePartial,
          onProgress,
          eta,
          checkpoint
        );
        changedProductIds = productIdsIn(months);
      }
      activePartial.monthsComplete = true;
      activePartial.changedProductIds = changedProductIds;
      await checkpoint();
    }
    months.sort((a, b) => monthIndex(a) - monthIndex(b));

    // 3. Sales history (with partner) of every image that sold. Partners
    // known from earlier updates stay until the user asks for a full update.
    const productsById = new Map<number, Product>(
      full ? [] : (effectivePrevious?.products ?? []).map((p) => [p.id, p])
    );
    for (const savedProduct of activePartial.fetchedProducts) {
      productsById.set(
        savedProduct.id,
        keepKnownPartners(savedProduct, productsById.get(savedProduct.id))
      );
    }

    if (!activePartial.productsComplete) {
      const doneIds = new Set(activePartial.productsDoneIds);
      let sinceSave = 0;

      for (let i = 0; i < changedProductIds.length; i++) {
        const id = changedProductIds[i];
        if (doneIds.has(id)) continue;

        onProgress({
          step: 'history',
          done: doneIds.size,
          total: changedProductIds.length,
          avgRequestMs: eta.avgMs(),
        });
        const t0 = Date.now();
        const product = await fetchProductHistory(session, id);
        eta.record(Date.now() - t0);

        doneIds.add(id);
        activePartial.productsDoneIds.push(id);
        if (product) {
          activePartial.fetchedProducts.push(product);
          productsById.set(
            product.id,
            keepKnownPartners(product, productsById.get(product.id))
          );
        }

        sinceSave += 1;
        if (sinceSave >= CHECKPOINT_EVERY) {
          sinceSave = 0;
          await checkpoint();
        }
      }
      activePartial.productsComplete = true;
      await checkpoint();
    }
    const products = [...productsById.values()];

    // 4. Shoots (completed submissions). Files are fetched again only for
    // new submissions or ones whose number of published files changed.
    let batchSummaries: BatchSummary[];
    if (activePartial.batchSummaries) {
      batchSummaries = activePartial.batchSummaries;
    } else {
      onProgress({ step: 'shootList', done: 0, total: 1 });
      batchSummaries = [];
      let lastPage = 1;
      for (let page = 1; page <= lastPage; page++) {
        const result = await fetchCompletedBatchPage(session, page);
        lastPage = result.lastPage;
        batchSummaries.push(...result.batches);
      }
      activePartial.batchSummaries = batchSummaries;
      await checkpoint();
    }

    const previousShoots = new Map(
      full ? [] : (effectivePrevious?.shoots ?? []).map((s) => [s.id, s])
    );
    const withPhotos = batchSummaries.filter(
      (b) => b.published_items_count > 0
    );
    const toFetch = withPhotos.filter(
      (b) =>
        previousShoots.get(b.id)?.publishedCount !== b.published_items_count
    );

    const fetched = new Map<number, Shoot>(
      activePartial.fetchedShoots.map((s) => [s.id, s])
    );
    const doneShoots = new Set(activePartial.shootsDoneIds);
    let sinceSave = 0;

    for (let i = 0; i < toFetch.length; i++) {
      const batch = toFetch[i];
      if (doneShoots.has(batch.id)) continue;

      onProgress({
        step: 'shoot',
        detail: batch.title,
        done: doneShoots.size,
        total: toFetch.length,
        avgRequestMs: eta.avgMs(),
      });
      const t0 = Date.now();
      const shoot = await fetchShoot(session, batch);
      eta.record(Date.now() - t0);

      doneShoots.add(batch.id);
      activePartial.shootsDoneIds.push(batch.id);
      activePartial.fetchedShoots.push(shoot);
      fetched.set(batch.id, shoot);

      sinceSave += 1;
      if (sinceSave >= CHECKPOINT_EVERY) {
        sinceSave = 0;
        await checkpoint();
      }
    }

    // Reused shoots still pick up a title changed on Cavan.
    const shoots = withPhotos.map(
      (b) =>
        fetched.get(b.id) ?? { ...previousShoots.get(b.id)!, title: b.title }
    );

    const submissionStats: SubmissionStats = {
      shoots: 0,
      submitted: 0,
      accepted: 0,
      micro: 0,
      rejected: 0,
    };
    let earliestDate: string | null = null;
    for (const b of batchSummaries) {
      submissionStats.shoots++;
      if (b.created_at) {
        const day = b.created_at.slice(0, 10);
        if (!earliestDate || day < earliestDate) earliestDate = day;
      }
      const macro = b.macro_items_count ?? b.published_items_count;
      const micro = b.micro_items_count ?? 0;
      const rejected =
        b.rejected_items_count ??
        Math.max(0, b.items_count - b.published_items_count);
      submissionStats.submitted += Math.max(
        b.items_count,
        b.published_items_count + rejected
      );
      submissionStats.accepted += macro;
      submissionStats.micro = (submissionStats.micro ?? 0) + micro;
      submissionStats.rejected += rejected;
    }
    if (earliestDate) submissionStats.sinceDate = earliestDate;

    return {
      syncedAt: new Date().toISOString(),
      photographerId: currentPhotographerId,
      cavanTotal: overview.total,
      cavanDownloads: overview.downloads,
      portfolioSize,
      portfolio,
      shoots,
      submissionStats,
      products,
      months,
      balanceTotal: accountStats.balanceTotal,
      pendingPayment: accountStats.pendingPayment,
      paymentHistory: accountStats.paymentHistory,
    };
  } catch (err) {
    await checkpoint().catch(() => undefined);
    throw err;
  } finally {
    await session.close().catch(() => undefined);
  }
};
