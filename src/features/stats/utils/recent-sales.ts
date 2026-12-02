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

/** Returns an ISO date (`YYYY-MM-DD`) `days` days ago (inclusive of today). */
export const cutoffDateIso = (days = 30, now = new Date()): string => {
  const d = new Date(now);
  d.setDate(d.getDate() - Math.max(0, days - 1));
  return d.toISOString().slice(0, 10);
};

/**
 * Returns a copy of `dataset` containing only sales on or after `cutoff`
 * (`YYYY-MM-DD`), keeping only products that have sales in that window.
 */
export const filterDatasetSince = (
  dataset: Dataset,
  cutoff: string
): Dataset => {
  const recentMonthProductIds = new Set<number>();
  const months = dataset.months
    .map((m) => {
      const items = m.items.filter((item) => {
        const recent = item.date.slice(0, 10) >= cutoff;
        if (recent && item.productId !== null) {
          recentMonthProductIds.add(item.productId);
        }
        return recent;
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
    const recentSales = product.sales.filter(
      (s) => s.date.slice(0, 10) >= cutoff
    );
    if (recentSales.length === 0 && !recentMonthProductIds.has(product.id)) {
      continue;
    }
    products.push({
      ...product,
      sales: recentSales,
    });
  }

  return {
    ...dataset,
    products,
    months,
  };
};

/** Collects a chronological list of sale events on or after `cutoff`. */
export const buildRecentFeed = (
  recentStats: Stats,
  recentDataset: Dataset,
  cutoff: string
): {
  events: RecentSaleEvent[];
  totalRevenue: number;
  totalCount: number;
} => {
  const events: RecentSaleEvent[] = [];
  let totalRevenue = 0;

  const proHistory = recentStats.photos.some((p) =>
    p.sales.some((s) => s.partner !== null)
  );
  const fallbackPartner = proHistory ? UNKNOWN_PARTNER : FREE_PARTNER;

  for (const photo of recentStats.photos) {
    for (let i = 0; i < photo.sales.length; i++) {
      const sale = photo.sales[i];
      const date = sale.date.slice(0, 10);
      if (date < cutoff) continue;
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
      const date = item.date.slice(0, 10);
      if (date < cutoff) continue;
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
