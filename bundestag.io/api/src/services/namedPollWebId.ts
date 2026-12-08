/**
 * Reads the id of a named poll on bundestag.de from what an editor typed: the number itself
 * ("1048") or the address of the poll
 * ("https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=1048").
 * Empty input means "no poll" and gives null; anything else throws.
 */
export const parseNamedPollWebId = (input?: string | null): string | null => {
  const value = (input ?? '').trim();
  if (value === '') {
    return null;
  }
  if (/^\d+$/.test(value)) {
    return String(Number(value));
  }
  const fromUrl = value.match(/^https?:\/\/(?:www\.)?bundestag\.de\/\S*[?&]id=(\d+)(?:[&#]\S*)?$/i);
  if (fromUrl) {
    return String(Number(fromUrl[1]));
  }
  throw new Error(
    `„${value}“ ist keine ID einer namentlichen Abstimmung. Erwartet wird die Zahl aus bundestag.de/parlament/plenum/abstimmung/abstimmung?id=…`,
  );
};
