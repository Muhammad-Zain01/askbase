import {describe, expect, it} from 'vitest';
import {DOCS_PATH, GROUPS, pagesFor, ROUTES, routeFor} from './routes';

describe('routeFor', () => {
  it('matches a page and the addresses under it, but not lookalikes', () => {
    expect(routeFor('/chat')?.label).toBe('Chat');
    expect(routeFor('/chat/abc-123')?.label).toBe('Chat');
    expect(routeFor('/chatter')).toBeUndefined();
    expect(routeFor('/evaluations')).toBeUndefined();
    expect(routeFor('/evaluations/reports/run-1')?.label).toBe('Reports');
    expect(routeFor('/ingestion/sources/source-1')?.path).toBe('/ingestion');
  });

  it('distinguishes evaluation defaults, organization settings and documentation', () => {
    expect(routeFor('/settings')?.group).toBe('Organization');
    expect(routeFor('/evaluations/settings')?.group).toBe('Evaluations');
    expect(routeFor(DOCS_PATH)).toBeUndefined();
    expect(routeFor(`${DOCS_PATH}/api`)).toBeUndefined();
  });
});

describe('sidebar groups', () => {
  it('separates everyday work from evaluation and organization management', () => {
    expect(GROUPS).toEqual(['Workspace', 'Evaluations', 'Organization']);
    expect(pagesFor('Workspace', true).map(r => r.label)).toEqual(['Ingestion', 'Chat', 'Releases', 'Assistant', 'Tools', 'Visitors', 'Jobs']);
    expect(pagesFor('Evaluations', true).map(r => r.label)).toEqual(['Questions', 'Reports', 'Defaults']);
    expect(pagesFor('Organization', true).map(r => r.label)).toEqual(['Team', 'Settings']);
  });

  it.each([false, true])('shows every permitted link exactly once for admin=%s', (admin) => {
    const visible = GROUPS.flatMap(group => pagesFor(group, admin));
    const allowed = ROUTES.filter(route => !route.hidden && (!route.admin || admin));
    expect(visible).toHaveLength(allowed.length);
    expect(visible).toEqual(expect.arrayContaining(allowed));
    if (!admin) expect(visible.map(r => r.path)).toEqual([
      '/ingestion', '/chat', '/releases', '/visitors', '/jobs', '/evaluations/questions', '/evaluations/reports', '/team',
    ]);
  });
});
