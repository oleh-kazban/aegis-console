import { describe, expect, it } from 'vitest';

import {
  ADM_EVENTS_DEFAULT_LIMIT,
  ADM_EVENTS_MAX_LIMIT,
  DEFAULT_ADM_EVENT_TYPES,
  serverAdmEventsQuerySchema,
  serverLogSearchQuerySchema,
} from './log.contract';

describe('ADM events query contract', () => {
  it('defaults to the non-position types and the default limit', () => {
    const parsed = serverAdmEventsQuerySchema.parse({});

    expect(parsed.types).toEqual([...DEFAULT_ADM_EVENT_TYPES]);
    expect(parsed.types).not.toContain('position');
    expect(parsed.limit).toBe(ADM_EVENTS_DEFAULT_LIMIT);
  });

  it('treats a blank types value as the default', () => {
    expect(serverAdmEventsQuerySchema.parse({ types: '   ' }).types).toEqual([
      ...DEFAULT_ADM_EVENT_TYPES,
    ]);
  });

  it('parses a comma-separated types list, trimming blanks and empty items', () => {
    expect(serverAdmEventsQuerySchema.parse({ types: ' kill , hit,, ' }).types).toEqual([
      'kill',
      'hit',
    ]);
  });

  it('rejects an unknown event type', () => {
    const result = serverAdmEventsQuerySchema.safeParse({ types: 'kill,bogus' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Unknown ADM event type 'bogus'.");
  });

  it('bounds the limit between 1 and the maximum', () => {
    expect(serverAdmEventsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(serverAdmEventsQuerySchema.parse({ limit: String(ADM_EVENTS_MAX_LIMIT) }).limit).toBe(
      ADM_EVENTS_MAX_LIMIT,
    );
    expect(
      serverAdmEventsQuerySchema.safeParse({ limit: String(ADM_EVENTS_MAX_LIMIT + 1) }).success,
    ).toBe(false);
  });
});

describe('search query boolean parsing', () => {
  it('accepts 1, 0 and an empty string and rejects other text', () => {
    expect(serverLogSearchQuerySchema.parse({ q: 'x', caseSensitive: '1' }).caseSensitive).toBe(
      true,
    );
    expect(serverLogSearchQuerySchema.parse({ q: 'x', caseSensitive: '0' }).caseSensitive).toBe(
      false,
    );
    expect(serverLogSearchQuerySchema.parse({ q: 'x', caseSensitive: '' }).caseSensitive).toBe(
      false,
    );
    expect(serverLogSearchQuerySchema.parse({ q: 'x', caseSensitive: false }).caseSensitive).toBe(
      false,
    );
    expect(serverLogSearchQuerySchema.safeParse({ q: 'x', caseSensitive: 'maybe' }).success).toBe(
      false,
    );
  });
});
