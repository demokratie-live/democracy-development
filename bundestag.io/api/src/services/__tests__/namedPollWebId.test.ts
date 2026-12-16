import { describe, expect, it } from 'vitest';
import { parseNamedPollWebId } from '../namedPollWebId';

describe('parseNamedPollWebId', () => {
  it('reads the number', () => {
    expect(parseNamedPollWebId('1048')).toBe('1048');
    expect(parseNamedPollWebId(' 993 ')).toBe('993');
    expect(parseNamedPollWebId('0993')).toBe('993');
  });

  it('reads the id from the address of the poll', () => {
    expect(
      parseNamedPollWebId(
        'https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=1048',
      ),
    ).toBe('1048');
    expect(
      parseNamedPollWebId('https://bundestag.de/parlament/plenum/abstimmung/abstimmung?id=1045#x'),
    ).toBe('1045');
    expect(
      parseNamedPollWebId('https://www.bundestag.de/apps/na/namensliste.form?id=993&ajax=true'),
    ).toBe('993');
  });

  it('gives null for empty input', () => {
    expect(parseNamedPollWebId('')).toBeNull();
    expect(parseNamedPollWebId('   ')).toBeNull();
    expect(parseNamedPollWebId(null)).toBeNull();
    expect(parseNamedPollWebId(undefined)).toBeNull();
  });

  it('refuses anything else', () => {
    expect(() => parseNamedPollWebId('abc')).toThrow(/keine ID/);
    expect(() => parseNamedPollWebId('21/652')).toThrow(/keine ID/);
    expect(() => parseNamedPollWebId('https://example.com/?id=1048')).toThrow(/keine ID/);
  });
});
