import {describe, expect, it} from 'vitest';
import {breadcrumbFor, GROUPS, navigationBlocks, ROUTES, routeFor} from './routes';

describe('routeFor', () => {
  it('matches a page and the addresses under it, but not lookalikes', () => {
    expect(routeFor('/chat')?.label).toBe('Chat');
    expect(routeFor('/chat/abc-123')?.label).toBe('Chat');
    expect(routeFor('/chatter')).toBeUndefined();
    expect(routeFor('/settings')?.label).toBe('Settings');
  });

  it('tells the two Settings pages apart, and finds a report by its address', () => {
    expect(routeFor('/settings')?.group).toBe('App');
    expect(routeFor('/evaluations/settings')?.section).toBe('Evaluations');
    expect(routeFor('/evaluations/reports/run-1')?.label).toBe('Reports');
    expect(routeFor('/evaluations')).toBeUndefined();
  });
});

describe('navigationBlocks', () => {
  it('shows members only the pages that do not change the organization', () => {
    const labels = (isAdmin: boolean) => navigationBlocks('Workspace', isAdmin).map((block) => (block.kind === 'page' ? block.route.label : block.name));
    expect(labels(false)).toEqual(['Ingestion', 'Chat', 'Releases', 'Visitors', 'Evaluations', 'Jobs', 'Team']);
    const section = navigationBlocks('Workspace', false).find((block) => block.kind === 'section');
    expect(section?.kind === 'section' && section.routes.map((route) => route.label)).toEqual(['Questions', 'Reports']);
    expect(navigationBlocks('App', false)).toEqual([]);
  });

  it('shows Evaluations once, with its three pages inside it', () => {
    const blocks = navigationBlocks('Workspace');
    expect(blocks.map((block) => (block.kind === 'page' ? block.route.label : block.name))).toEqual(['Ingestion', 'Chat', 'Releases', 'Assistant', 'Visitors', 'Evaluations', 'Jobs', 'Team']);
    const section = blocks.find((block) => block.kind === 'section' && block.name === 'Evaluations');
    expect(section?.kind === 'section' && section.routes.map((route) => route.label)).toEqual(['Questions', 'Reports', 'Settings']);
  });

  it('keeps website details under Ingestion without a separate sidebar link', () => {
    expect(routeFor('/ingestion/sources/source-1')?.path).toBe('/ingestion');
    expect(breadcrumbFor(routeFor('/ingestion/sources/source-1')!)).toEqual(['Workspace', 'Ingestion']);
  });

  it('keeps the app Settings page apart from the evaluation one', () => {
    expect(navigationBlocks('App').map((block) => block.kind)).toEqual(['page']);
  });

  it('covers every visible route exactly once', () => {
    const shown = GROUPS.flatMap((group) => navigationBlocks(group).flatMap((block) => (block.kind === 'page' ? [block.route] : block.routes)));
    expect(shown).toHaveLength(ROUTES.filter((route) => !route.hidden).length);
  });
});

describe('breadcrumbFor', () => {
  it('includes the section for pages inside one', () => {
    expect(breadcrumbFor(routeFor('/evaluations/reports')!)).toEqual(['Workspace', 'Evaluations', 'Reports']);
    expect(breadcrumbFor(routeFor('/chat')!)).toEqual(['Workspace', 'Chat']);
  });
});
