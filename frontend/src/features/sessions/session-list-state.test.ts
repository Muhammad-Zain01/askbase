import {describe, expect, it} from 'vitest';
import type {ChatSession} from '@/lib/api';
import {appendPage, upsertSession} from './session-list-state';

const session = (id: string, updatedAt: string, title = id): ChatSession => ({id, title, createdAt: updatedAt, updatedAt});

describe('upsertSession', () => {
  it('replaces a renamed session and moves it to where its new time puts it', () => {
    const list = [session('b', '2026-12-01T12:00:00+00:00'), session('a', '2026-12-01T11:00:00+00:00')];
    const renamed = session('a', '2026-12-01T13:00:00+00:00', 'Renamed');
    expect(upsertSession(list, renamed).map((item) => [item.id, item.title])).toEqual([
      ['a', 'Renamed'],
      ['b', 'b'],
    ]);
  });
});

describe('appendPage', () => {
  it('skips sessions already listed', () => {
    const list = [session('a', '2'), session('b', '1')];
    expect(appendPage(list, [session('b', '1'), session('c', '0')]).map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});
