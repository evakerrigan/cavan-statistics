import type { Dataset, Product } from '@/types/cavan';
import { FREE_PARTNER, type Stats, UNKNOWN_PARTNER } from './aggregate';

export type RecentSaleEvent = {
  id: string;
  date: string;
  product: Product | null;
  shootKey: string | null;
  collection: 'macro' | 'micro' | null;
  partner: string;
  amount: number;
  desc: string | null;
};

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Returns the latest `YYYY-MM` month that has at least one sale in `dataset`,
 * or `null` when there are no sales yet.
 */
export const latestReportMonth = (dataset: Dataset): string | null => {
  let latest: string | null = null;
  const consider = (date: string) => {
    const ym = date.slice(0, 7);
    if (ym && (!latest || ym > latest)) {
      latest = ym;
    }
  };

  for (const m of dataset.months) {
    for (const item of m.items) {
      consider(item.date);
    }
  }
  for (const p of dataset.products) {
    for (const s of p.sales) {
      consider(s.date);
    }
  }
  return latest;
};

/**
 * Returns a copy of `dataset` containing only sales from `monthKey` (`YYYY-MM`),
 * keeping only products that have sales in that report.
 */
export const filterDatasetByMonth = (
  dataset: Dataset,
  monthKey: string | null
): Dataset => {
  if (!monthKey) {
    return { ...dataset, products: [], months: [] };
  }

  const monthProductIds = new Set<number>();
  const months = dataset.months
    .map((m) => {
      const items = m.items.filter((item) => {
        const match = item.date.slice(0, 7) === monthKey;
        if (match && item.productId !== null) {
          monthProductIds.add(item.productId);
        }
        return match;
      });
      return {
        ...m,
        items,
        total: round(items.reduce((sum, item) => sum + item.amount, 0)),
      };
    })
    .filter((m) => m.items.length > 0);

  const products: Product[] = [];
  for (const product of dataset.products) {
    const reportSales = product.sales.filter(
      (s) => s.date.slice(0, 7) === monthKey
    );
    if (reportSales.length === 0 && !monthProductIds.has(product.id)) {
      continue;
    }
    products.push({
      ...product,
      sales: reportSales,
    });
  }

  return {
    ...dataset,
    products,
    months,
  };
};

/** Collects a chronological list of sale events for the given `monthKey`. */
export const buildRecentFeed = (
  recentStats: Stats,
  recentDataset: Dataset,
  monthKey: string | null
): {
  events: RecentSaleEvent[];
  totalRevenue: number;
  totalCount: number;
} => {
  if (!monthKey) {
    return { events: [], totalRevenue: 0, totalCount: 0 };
  }

  const events: RecentSaleEvent[] = [];
  let totalRevenue = 0;

  const proHistory = recentStats.photos.some((p) =>
    p.sales.some((s) => s.partner !== null)
  );
  const fallbackPartner = proHistory ? UNKNOWN_PARTNER : FREE_PARTNER;

  for (const photo of recentStats.photos) {
    for (let i = 0; i < photo.sales.length; i++) {
      const sale = photo.sales[i];
      if (sale.date.slice(0, 7) !== monthKey) continue;
      const date = sale.date.slice(0, 10);
      totalRevenue += sale.amount;
      events.push({
        id: `${photo.product.id}:${date}:${sale.partner ?? ''}:${i}`,
        date,
        product: photo.product,
        shootKey: photo.shootKey,
        collection: photo.collection,
        partner: sale.partner ?? fallbackPartner,
        amount: sale.amount,
        desc: null,
      });
    }
  }

  for (const month of recentDataset.months) {
    for (let i = 0; i < month.items.length; i++) {
      const item = month.items[i];
      if (item.productId !== null) continue;
      if (item.date.slice(0, 7) !== monthKey) continue;
      const date = item.date.slice(0, 10);
      totalRevenue += item.amount;
      events.push({
        id: `other:${month.year}-${month.month}:${date}:${i}`,
        date,
        product: null,
        shootKey: null,
        collection: null,
        partner: fallbackPartner,
        amount: item.amount,
        desc: item.desc,
      });
    }
  }

  events.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);

  return {
    events,
    totalRevenue: round(totalRevenue),
    totalCount: events.length,
  };
};
