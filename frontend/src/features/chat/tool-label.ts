import type {Activity} from '@/lib/api/agent-stream';

const labels: Record<string, string> = {
  knowledge: 'Search knowledge',
  retrieve_knowledge: 'Search knowledge',
  search_web: 'Search web',
  search_news: 'Search news',
  scrape_page: 'Read web page',
  map_site: 'Map website',
  crawl_site: 'Crawl website',
  research_web: 'Research web',
  lookup_company: 'Look up company',
  monid_discover: 'Find a data tool',
  monid_inspect: 'Read its fields',
  monid_run: 'Get the data',
};

/** What people call this tool. */
export const toolLabel = (item: Pick<Activity, 'name' | 'input'>) => item.input.label ?? labels[item.name] ?? 'Tool';
