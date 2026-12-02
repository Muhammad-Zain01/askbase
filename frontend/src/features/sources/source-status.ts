import type {WebsitePage, WebsiteSource} from '@/lib/api/sources';
import type {BadgeTone} from '@/ui/badge';

export const WEBSITE_MODE: Record<WebsiteSource['mode'], string> = {
  single: 'Single page',
  crawl: 'Whole website',
  selected: 'Selected pages',
};

export const WEBSITE_STATUS: Record<WebsiteSource['status'], {label: string; tone: BadgeTone}> = {
  queued: {label: 'Queued', tone: 'neutral'},
  crawling: {label: 'Scraping', tone: 'primary'},
  ready: {label: 'Ready', tone: 'success'},
  partial: {label: 'Some pages failed', tone: 'warning'},
  failed: {label: 'Failed', tone: 'danger'},
};

export const PAGE_STATUS: Record<WebsitePage['status'], {label: string; tone: BadgeTone}> = {
  queued: {label: 'Queued', tone: 'neutral'},
  fetching: {label: 'Scraping', tone: 'primary'},
  indexing: {label: 'Indexing', tone: 'primary'},
  ready: {label: 'Ready', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
  skipped: {label: 'Skipped', tone: 'neutral'},
  excluded: {label: 'Excluded', tone: 'neutral'},
};
