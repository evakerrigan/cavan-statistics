/**
 * Talks to Cavan's own JSON API from inside a cavanimages.com tab.
 *
 * Requests are executed in the page itself (`world: 'MAIN'`), so they carry the
 * user's existing login session and CSRF token exactly like the site's own
 * requests do. Nothing is stored or sent anywhere else.
 */

import {
  CAVAN_REQUEST_DELAY,
  pause,
  type SessionOptions,
  throwIfAborted,
} from './request-pacing';

export const CAVAN_ORIGIN = 'https://www.cavanimages.com';
const CAVAN_TAB_URL = `${CAVAN_ORIGIN}/account/reporting/sales`;

/** Cavan returned no data — usually the user is not logged in. */
export class CavanAuthError extends Error {
  constructor() {
    super('Cavan returned no data: not logged in at cavanimages.com?');
    this.name = 'CavanAuthError';
  }
}

export class CavanHttpError extends Error {
  readonly status: number;

  constructor(status: number, path: string) {
    super(`Cavan responded with ${status} to ${path}`);
    this.name = 'CavanHttpError';
    this.status = status;
  }
}

export const isExtensionContext = (): boolean =>
  typeof chrome !== 'undefined' && !!chrome.scripting;

const waitForTabLoad = (tabId: number) =>
  new Promise<void>((resolve) => {
    const listener = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });

export type CavanSession = {
  post: <T>(path: string, body: unknown) => Promise<T>;
  /** The logged-in contributor's photographer ID, read from the page. */
  photographerId: () => Promise<number | null>;
  close: () => Promise<void>;
};

/**
 * Finds an open cavanimages.com tab (or opens one in the background) and
 * returns a session for making API calls through it.
 */
export const openCavanSession = async (
  options?: SessionOptions
): Promise<CavanSession> => {
  const signal = options?.signal;
  throwIfAborted(signal);
  const existing = await chrome.tabs.query({ url: `${CAVAN_ORIGIN}/*` });
  let tabId = existing.find((t) => t.status === 'complete')?.id;
  let createdTab = false;

  if (tabId === undefined) {
    const tab = await chrome.tabs.create({ url: CAVAN_TAB_URL, active: false });
    tabId = tab.id!;
    createdTab = true;
    await waitForTabLoad(tabId);
    if (signal?.aborted) {
      await chrome.tabs.remove(tabId).catch(() => undefined);
      throwIfAborted(signal);
    }
  }

  const targetTabId = tabId;

  const post = async <T>(path: string, body: unknown): Promise<T> => {
    throwIfAborted(signal);
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: 'MAIN',
      args: [path, body],
      // Runs inside the Cavan page: must be self-contained.
      func: async (url: string, payload: unknown) => {
        const page = window as unknown as {
          Laravel?: { csrfToken?: string };
        };
        const token =
          page.Laravel?.csrfToken ??
          document
            .querySelector('meta[name="csrf-token"]')
            ?.getAttribute('content') ??
          '';
        const res = await fetch(url, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-CSRF-TOKEN': token,
          },
          body: JSON.stringify(payload),
        });
        return { status: res.status, text: await res.text() };
      },
    });

    await pause(CAVAN_REQUEST_DELAY, 0, signal);

    const result = injection?.result;
    if (!result || result.status === 401 || result.status === 419) {
      throw new CavanAuthError();
    }
    if (result.status >= 400) {
      throw new CavanHttpError(result.status, path);
    }
    try {
      return JSON.parse(result.text) as T;
    } catch {
      // A redirect to the login page comes back as HTML.
      throw new CavanAuthError();
    }
  };

  const photographerId = async () => {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: targetTabId },
      world: 'MAIN',
      // Cavan pages embed the user profile as JSON in an inline script.
      func: () => {
        const m = /"photographer_id":(\d+)/.exec(
          document.documentElement.innerHTML
        );
        return m ? Number(m[1]) : null;
      },
    });
    return injection?.result ?? null;
  };

  const close = async () => {
    if (createdTab) await chrome.tabs.remove(targetTabId);
  };

  return { post, photographerId, close };
};
