import {useEffect, useRef, type ReactNode} from 'react';
import {useMatch} from 'react-router';
import {listJobs} from '@/lib/api/jobs';
import {useResource} from '@/lib/use-resource';
import {isJobActive} from '@/features/evaluations/jobs';
import {JobsContext} from './jobs-context';
import {useOrgId} from '@/features/organizations/organization-context';

export function JobsProvider({children}: {children: ReactNode}) {
  const orgId = useOrgId();
  const jobs = useResource(orgId, (signal) => listJobs(orgId, signal), (items) => items?.some(isJobActive) ? 3000 : null);
  // Pick up jobs submitted by another browser without polling a terminal list.
  const onJobs = !!useMatch('/jobs');
  const previous = useRef(onJobs);
  const {reload} = jobs;
  useEffect(() => {
    if (onJobs && !previous.current) reload();
    previous.current = onJobs;
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [onJobs, reload]);
  const activeCount = jobs.data?.filter(isJobActive).length ?? 0;
  return <JobsContext.Provider value={{...jobs, activeCount}}>{children}</JobsContext.Provider>;
}
