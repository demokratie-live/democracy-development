import axios from 'axios';

// The XML that DIP links (dserver.bundestag.de) stays the preliminary partial
// version for long sessions. The final version is only published on the
// Open Data page of bundestag.de, under a blob id that cannot be derived.
const LIST_IDS: Record<number, string> = {
  21: '1058442-1058442',
};

const PAGE_SIZE = 10;
const MAX_PAGES = 100;
const REQUEST_DELAY_MS = 1000;

const ENTRY =
  /href="(?<url>https:\/\/www\.bundestag\.de\/resource\/blob\/\d+\/(?<period>\d{2})(?<meeting>\d{3})\.xml)"[^>]*>\s*<span>(?<title>[^<]*)<\/span>/g;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** meeting number -> URL of the final XML; partial protocols are left out */
export const parseOpenDataList = (html: string, period: number) => {
  const urls = new Map<number, string>();
  for (const match of html.matchAll(ENTRY)) {
    const { url, title } = match.groups!;
    if (parseInt(match.groups!.period) !== period) continue;
    if (/teilprotokoll/i.test(title)) continue;
    urls.set(parseInt(match.groups!.meeting), url);
  }
  return urls;
};

export const fetchFinalXmlUrls = async (period: number) => {
  const urls = new Map<number, string>();
  const listId = LIST_IDS[period];
  if (!listId) return urls;

  for (let page = 0; page < MAX_PAGES; page++) {
    if (page > 0) await sleep(REQUEST_DELAY_MS);
    const { data } = await axios.get<string>(`https://www.bundestag.de/ajax/filterlist/de/services/opendata/${listId}`, {
      params: { offset: page * PAGE_SIZE, limit: PAGE_SIZE },
      responseType: 'text',
      timeout: 30000,
    });
    if (!/resource\/blob\//.test(data)) break;
    parseOpenDataList(data, period).forEach((url, meeting) => urls.set(meeting, url));
  }
  return urls;
};
