import { readFileSync } from 'fs';
import { join } from 'path';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchFinalXmlUrls, parseOpenDataList } from './opendata';

vi.mock('axios');

const page = readFileSync(join(__dirname, '__fixtures__/opendata-21-offset-0.html'), 'utf8');

const entry = (url: string, title: string) =>
  `<a href="${url}" target="_blank" class="e-linkListItem__anchor">\n<span>\n${title} </span>`;

describe('parseOpenDataList', () => {
  it('maps meeting numbers to final XML URLs', () => {
    const urls = parseOpenDataList(page, 21);
    expect(urls.size).toBe(10);
    expect(urls.get(116)).toBe('https://www.bundestag.de/resource/blob/1244714/21116.xml');
    expect(urls.get(107)).toBe('https://www.bundestag.de/resource/blob/1232962/21107.xml');
  });

  it('leaves out partial protocols', () => {
    const html = entry(
      'https://www.bundestag.de/resource/blob/1199999/21096.xml',
      'Teilprotokoll der 96. Sitzung von Donnerstag, dem 24. September 2026',
    );
    expect(parseOpenDataList(html, 21).size).toBe(0);
  });

  it('leaves out other periods', () => {
    const html = entry('https://www.bundestag.de/resource/blob/1/20001.xml', 'Plenarprotokoll der 1. Sitzung');
    expect(parseOpenDataList(html, 21).size).toBe(0);
  });
});

describe('fetchFinalXmlUrls', () => {
  afterEach(() => vi.mocked(axios.get).mockReset());

  it('pages through the list until it is empty', async () => {
    vi.useFakeTimers();
    vi.mocked(axios.get)
      .mockResolvedValueOnce({ data: page })
      .mockResolvedValueOnce({ data: entry('https://www.bundestag.de/resource/blob/1194568/21089.xml', 'Plenarprotokoll der 89. Sitzung') })
      .mockResolvedValueOnce({ data: '<p>Keine Ergebnisse</p>' });

    const result = fetchFinalXmlUrls(21);
    await vi.runAllTimersAsync();
    const urls = await result;
    vi.useRealTimers();

    expect(axios.get).toHaveBeenCalledTimes(3);
    expect(vi.mocked(axios.get).mock.calls[1][1]?.params).toEqual({ offset: 10, limit: 10 });
    expect(urls.size).toBe(11);
    expect(urls.get(89)).toBe('https://www.bundestag.de/resource/blob/1194568/21089.xml');
  });

  it('does not request periods without a known list', async () => {
    expect((await fetchFinalXmlUrls(19)).size).toBe(0);
    expect(axios.get).not.toHaveBeenCalled();
  });
});
