export const CRON_NAME = 'NamedPolls';

export const MAX_CONCURRENCY = process.env.MAX_CONCURRENCY ? Number(process.env.MAX_CONCURRENCY) : 1;
export const MAX_REQUESTS_PER_MINUTE = process.env.MAX_REQUESTS_PER_MINUTE
  ? Number(process.env.MAX_REQUESTS_PER_MINUTE)
  : 100;

export const BASE_URL = 'https://www.bundestag.de';

/**
 * Comma separated bundestag.de poll ids (abstimmung?id=…). When set, only these polls are imported,
 * e.g. right after assigning them by hand: ONLY_WEB_IDS=1048,993
 */
export const ONLY_WEB_IDS = (process.env.ONLY_WEB_IDS ?? '')
  .split(',')
  .map((id) => id.trim())
  .filter((id) => /^\d+$/.test(id))
  .map((id) => String(Number(id)));

export const CRAWLER_LABELS = {
  LIST: 'LIST',
  POLL: 'POLL',
} as const;
