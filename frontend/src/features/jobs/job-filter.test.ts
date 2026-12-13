import {describe, expect, it} from 'vitest';
import type {BackgroundJob} from '@/lib/api/jobs';
import {filterJobs} from './job-filter';

const job = (id: string, kind: BackgroundJob['kind'], status: BackgroundJob['status']) => ({id, kind, status}) as BackgroundJob;
const jobs = [job('a', 'ingest_file', 'running'), job('b', 'evaluate', 'failed'), job('c', 'generate', 'queued'), job('d', 'ingest_website', 'completed')];
const ids = (list: BackgroundJob[]) => list.map((item) => item.id);

describe('filterJobs', () => {
  it('keeps everything by default', () => {
    expect(ids(filterJobs(jobs, 'all', 'all'))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('treats queued and running as active', () => {
    expect(ids(filterJobs(jobs, 'active', 'all'))).toEqual(['a', 'c']);
  });

  it('splits ingestion from evaluation work', () => {
    expect(ids(filterJobs(jobs, 'all', 'ingestion'))).toEqual(['a', 'd']);
    expect(ids(filterJobs(jobs, 'failed', 'evaluation'))).toEqual(['b']);
  });
});
