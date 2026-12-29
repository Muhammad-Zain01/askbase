import {describe, expect, it} from 'vitest';
import {formatBytes, formatDate, formatDateTime, formatDuration, formatElapsed, formatRelative, passageLocation, pluralize} from './format';

describe('formatBytes', () => {
  it('uses the largest unit that keeps the number readable', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(20 * 1024)).toBe('20 KB');
    expect(formatBytes(1.5 * 1024 ** 2)).toBe('1.5 MB');
  });
});

describe('pluralize', () => {
  it('picks the singular only for one', () => {
    expect(pluralize(1, 'passage')).toBe('1 passage');
    expect(pluralize(0, 'passage')).toBe('0 passages');
    expect(pluralize(1200, 'passage')).toBe('1,200 passages');
  });
});

describe('passageLocation', () => {
  it('prefers the PDF page and falls back to the chunk number', () => {
    expect(passageLocation({page: 4, chunk: 9})).toBe('Page 4');
    expect(passageLocation({page: null, chunk: 2})).toBe('Chunk 2');
  });
});

describe('formatDuration', () => {
  it('picks a unit by length', () => {
    expect(formatDuration('2026-12-01T12:00:00.000Z', '2026-12-01T12:00:00.850Z')).toBe('850 ms');
    expect(formatDuration('2026-12-01T12:00:00Z', '2026-12-01T12:00:03.2Z')).toBe('3.2 s');
    expect(formatDuration('2026-12-01T12:00:00Z', '2026-12-01T12:02:05Z')).toBe('2 min 5 s');
  });

  it('is null while unfinished or when the times make no sense', () => {
    expect(formatDuration('2026-12-01T12:00:00Z', null)).toBeNull();
    expect(formatDuration('nonsense', '2026-12-01T12:00:00Z')).toBeNull();
  });
});

describe('formatDate', () => {
  it('shows the day alone, and unreadable input as is', () => {
    expect(formatDate('2026-12-22T12:00:00Z')).toBe('Dec 22, 2026');
    expect(formatDate('not a date')).toBe('not a date');
  });
});

describe('formatDateTime', () => {
  it('shows unreadable input unchanged', () => {
    expect(formatDateTime('not a date')).toBe('not a date');
  });
});

describe('formatRelative', () => {
  const now = new Date('2026-12-10T12:00:00Z').getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('steps from minutes to hours to days to a date', () => {
    expect(formatRelative(ago(20_000), now)).toBe('Just now');
    expect(formatRelative(ago(5 * 60_000), now)).toBe('5 min ago');
    expect(formatRelative(ago(3 * 3_600_000), now)).toBe('3 h ago');
    expect(formatRelative(ago(26 * 3_600_000), now)).toBe('Yesterday');
    expect(formatRelative(ago(4 * 86_400_000), now)).toBe('4 days ago');
    expect(formatRelative('2026-11-20T12:00:00Z', now)).toBe('Nov 20');
    expect(formatRelative('2025-11-20T12:00:00Z', now)).toBe('Nov 20, 2025');
  });
});

describe('formatElapsed', () => {
  it('counts seconds, then minutes, and never goes negative', () => {
    expect(formatElapsed(42_000)).toBe('42s');
    expect(formatElapsed(75_000)).toBe('1m 15s');
    expect(formatElapsed(-5_000)).toBe('0s');
  });
});
