import {createContext, useContext} from 'react';
import type {BackgroundJob} from '@/lib/api/jobs';
import type {Resource} from '@/lib/use-resource';

export const JobsContext = createContext<(Resource<BackgroundJob[]> & {activeCount: number}) | null>(null);

export function useJobs() {
  const jobs = useContext(JobsContext);
  if (!jobs) throw new Error('useJobs needs a JobsProvider.');
  return jobs;
}
