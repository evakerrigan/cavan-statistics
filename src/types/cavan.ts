// Data collected from Cavan Images and kept in extension storage.
// Only the fields the statistics need are kept; raw API responses are
// trimmed down in `features/sync/api`.

export type Sale = {
  /** ISO date, e.g. `2026-08-15`. */
  date: string;
  amount: number;
  /** Partner agency (Adobe, Getty, …); `null` when unknown. */
  partner: string | null;
};

/** A published image on Cavan, with its sales history. */
export type Product = {
  id: number;
  fileName: string;
  headline: string;
  /** ISO date the product went live on Cavan. */
  createdAt: string | null;
  thumbUrl: string;
  url: string;
  sales: Sale[];
};

/** A published file inside a submission (a shoot). */
export type ShootPhoto = {
  itemId: number;
  fileName: string;
  headline: string | null;
  publishedAt: string | null;
  thumbUrl: string | null;
};

/**
 * An image in the portfolio (Portfolio Manager). Unlike sales data it carries
 * Cavan's shoot ID, and its Cavan file name embeds the submission item ID:
 * `CR_<shoot code>-<item id>-01.jpg`.
 */
export type PortfolioItem = {
  id: number;
  shootId: number;
  /** File name as uploaded, e.g. `031A3282-1.jpg`. */
  fileName: string;
  /** File name on Cavan, e.g. `CR_KSLI210609-767409-01.jpg`. */
  cavanFileName: string;
  /**
   * Cavan's collection: `2` is macro (`CR_` files), `3` is micro (`R_`
   * files). Missing in data synced before it was collected.
   */
  collectionId?: number | null;
  headline: string;
  createdAt: string;
  thumbUrl: string;
};

/** A completed submission. One submission is one shoot. */
export type Shoot = {
  id: number;
  title: string;
  /** Cavan's internal shoot code, e.g. `KSLI260925`. */
  code: string | null;
  createdAt: string;
  itemsCount: number;
  publishedCount: number;
  photos: ShootPhoto[];
};

export type MonthSaleItem = {
  productId: number | null;
  date: string;
  amount: number;
  desc: string | null;
};

export type MonthSales = {
  year: number;
  month: number;
  total: number;
  items: MonthSaleItem[];
};

/**
 * A shoot the user put together by hand, for images Cavan cannot link to any
 * submission (e.g. very old uploads). Kept separately from the synced data so
 * re-syncing never touches it.
 */
export type ManualShoot = {
  id: string;
  title: string;
  productIds: number[];
  createdAt: string;
};

/** Names the user gave to shoots, by shoot key (e.g. `legacy:61359`). */
export type ShootTitles = Record<string, string>;

/**
 * Shoots the user joined together, as source key -> target key. Used when one
 * photo session was uploaded to Cavan in several parts.
 */
export type ShootMerges = Record<string, string>;

/**
 * Years the user switched off in the charts of the “By upload year” tab, as
 * chart ID -> upload years.
 */
export type HiddenChartYears = Record<string, string[]>;

export type PaymentHistoryItem = {
  /** ISO date, e.g. `2026-09-25`. */
  date: string;
  amount: number;
  status: string;
  method: string | null;
};

export type SubmissionStats = {
  shoots: number;
  submitted: number;
  /** Accepted into the Macro collection (`collection_id === 2`). */
  accepted: number;
  /** Accepted into the Micro collection (`collection_id === 3`). */
  micro?: number;
  rejected: number;
  /** Earliest submission date (`YYYY-MM-DD`) in Submit Content. */
  sinceDate?: string | null;
};

export type Dataset = {
  /** ISO timestamp of the last successful sync. */
  syncedAt: string;
  /** Cavan photographer ID of the account this dataset belongs to. */
  photographerId?: number | null;
  /** Lifetime earnings as reported by Cavan, used to check completeness. */
  cavanTotal: number;
  cavanDownloads: number;
  /**
   * Images in the portfolio, as on the Cavan dashboard. Missing in data
   * synced before this field existed.
   */
  portfolioSize?: number;
  /** Every image in the portfolio. Missing in older synced data. */
  portfolio?: PortfolioItem[];
  shoots: Shoot[];
  /** Aggregated acceptance stats across all completed submissions (including 0-accepted). */
  submissionStats?: SubmissionStats;
  products: Product[];
  months: MonthSales[];
  /** Current unpaid balance on Cavan. Missing in older synced data. */
  balanceTotal?: number;
  /** Pending payout amount on Cavan. Missing in older synced data. */
  pendingPayment?: number;
  /** Payout history from Cavan dashboard. Missing in older synced data. */
  paymentHistory?: PaymentHistoryItem[];
};
