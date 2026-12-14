import { describe, expect, it } from 'vitest';

import {
  addWhitelistEntries,
  classifyWhitelistId,
  parseWhitelistBulkText,
  parseWhitelistFile,
  removeWhitelistEntry,
} from './whitelist';

const STEAM_A = '76561198000000001';
const STEAM_B = '76561198000000002';
const UID_A = 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789abcdef0=';
const UID_SLASHES = 'ab//efgHiJkLmNoPqRsTuVwXyZ01234567+9/bcdef0=';
const LATIN1_NOTE = Buffer.from('Гравець Р', 'utf8').toString('latin1');

describe('classifyWhitelistId', () => {
  it('recognises a 17-digit Steam64 and a 44-character UID', () => {
    expect(classifyWhitelistId(`  ${STEAM_A}  `)).toEqual({ id: STEAM_A, idType: 'steam64' });
    expect(classifyWhitelistId(UID_A)).toEqual({ id: UID_A, idType: 'bohemia' });
  });

  it.each(['0123456789abcdef0123456789abcdef', '12345', ''])('rejects %j', raw => {
    expect(classifyWhitelistId(raw)).toBeNull();
  });
});

describe('parseWhitelistFile', () => {
  it('reads the entries with their notes and ignores comments, junk and duplicates', () => {
    const raw = [
      '// Server whitelist',
      '',
      `${STEAM_A}\t// Alice`,
      `${UID_A} // Bob`,
      `${STEAM_B} trailing junk`,
      `${STEAM_A} // Duplicate`,
    ].join('\r\n');

    expect(parseWhitelistFile(raw)).toEqual([
      { id: STEAM_A, idType: 'steam64', comment: 'Alice' },
      { id: UID_A, idType: 'bohemia', comment: 'Bob' },
    ]);
  });

  it('reads an ID that contains // before looking for the note', () => {
    expect(parseWhitelistFile(`${UID_SLASHES}\t// Cara\n`)).toEqual([
      { id: UID_SLASHES, idType: 'bohemia', comment: 'Cara' },
    ]);
  });

  it('ignores a leading byte order mark and keeps the bytes of a latin1 note', () => {
    expect(parseWhitelistFile(`ï»¿${STEAM_A} // ${LATIN1_NOTE}\n`)).toEqual([
      { id: STEAM_A, idType: 'steam64', comment: LATIN1_NOTE },
    ]);
  });
});

describe('addWhitelistEntries', () => {
  const content = `// header\r\n\r\njunk\r\n${STEAM_A}\t// ${LATIN1_NOTE}`;

  it('keeps the existing text, appends in its line ending and skips listed IDs', () => {
    const result = addWhitelistEntries(content, [
      { id: STEAM_A, comment: 'Again' },
      { id: STEAM_B, comment: 'Charlie' },
      { id: UID_A },
      { id: UID_A },
    ]);

    expect(result).toEqual({
      base: `${content}\r\n`,
      append: `${STEAM_B}\t// Charlie\r\n${UID_A}\r\n`,
      added: [
        { id: STEAM_B, idType: 'steam64', comment: 'Charlie' },
        { id: UID_A, idType: 'bohemia', comment: '' },
      ],
      skipped: [STEAM_A, UID_A],
    });
  });

  it('leaves the content as it is when nothing is new', () => {
    expect(addWhitelistEntries(content, [{ id: STEAM_A }])).toMatchObject({
      base: content,
      append: '',
    });
  });

  it.each([`a\n${STEAM_B}`, 'a\r' + STEAM_B, 'a\0b'])(
    'refuses the note %j, which would write a second line',
    comment => {
      expect(() => addWhitelistEntries('', [{ id: STEAM_A, comment }])).toThrow();
    },
  );

  it('refuses an ID that is not a Steam64 or UID', () => {
    expect(() => addWhitelistEntries('', [{ id: 'nobody' }])).toThrow();
  });
});

describe('removeWhitelistEntry', () => {
  it('removes every line of the ID and keeps the others byte for byte', () => {
    const content = `// Staff\r\n${STEAM_A}\t// Alice\r\njunk\n${STEAM_B} // ${LATIN1_NOTE}\r\n${STEAM_A}`;

    expect(removeWhitelistEntry(content, STEAM_A)).toEqual({
      content: `// Staff\r\njunk\n${STEAM_B} // ${LATIN1_NOTE}\r\n`,
      removed: true,
    });
  });

  it('removes a UID that contains //', () => {
    expect(removeWhitelistEntry(`${UID_SLASHES} // Cara\n`, UID_SLASHES)).toEqual({
      content: '',
      removed: true,
    });
  });

  it.each([STEAM_B, 'nobody'])('leaves the content alone for %s', id => {
    expect(removeWhitelistEntry(`${STEAM_A}\n`, id)).toEqual({
      content: `${STEAM_A}\n`,
      removed: false,
    });
  });
});

describe('parseWhitelistBulkText', () => {
  it('splits a paste into entries and invalid lines, once per ID', () => {
    const bulk = [
      '// Pasted list',
      `${STEAM_A} // Alice`,
      'not-a-valid-id',
      '',
      UID_A,
      STEAM_A,
    ].join('\r\n');

    expect(parseWhitelistBulkText(bulk)).toEqual({
      entries: [
        { id: STEAM_A, idType: 'steam64', comment: 'Alice' },
        { id: UID_A, idType: 'bohemia', comment: '' },
      ],
      invalidLines: ['not-a-valid-id'],
    });
  });
});
