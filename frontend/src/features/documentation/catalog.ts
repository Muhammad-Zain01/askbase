import {apiGuides} from './api';
import type {Guide} from './guide';
import {guides} from './guides';

/** Every documentation page in reading order. */
export const pages: Guide[] = [...guides, ...apiGuides];

/** The pages that mention `query` in their name, group, summary or section titles. An empty query matches all. */
export function findTopics(query: string, list: Guide[] = pages): Guide[] {
  const term = query.trim().toLowerCase();
  return list.filter(page =>
    [page.label, page.group, page.title, page.summary, ...page.sections.map(section => section.title)]
      .some(text => text.toLowerCase().includes(term)));
}
