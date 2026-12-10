import type {ReactNode} from 'react';
import {listJobs} from '@/lib/api/jobs';
import {useResource} from '@/lib/use-resource';
import {isJobActive} from '@/features/evaluations/jobs';
import {JobsContext} from './jobs-context';
import {useOrgId} from '@/features/organizations/organization-context';

export function JobsProvider({children}: {children: ReactNode}) {
  const orgId = useOrgId();
  const jobs = useResource('jobs', (signal) => listJobs(orgId, signal), (items) => items?.some(isJobActive) ? 3000 : 5000);
  const activeCount = jobs.data?.filter(isJobActive).length ?? 0;
  return <JobsContext.Provider value={{...jobs, activeCount}}>{children}</JobsContext.Provider>;
}
