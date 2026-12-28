import {Link} from 'react-router';
import {useIsAdmin} from '@/features/organizations/organization-context';
import type {Cause} from '@/lib/api/evaluations';
import {buttonVariants} from '@/ui/button-variants';
import {CAUSE} from './labels';
import {Section} from './section';

/** Why an answer probably failed, and where to fix it. The passages below it show why. */
export function LikelyCause({cause, searched}: {cause: Cause; searched: boolean}) {
  const isAdmin = useIsAdmin();
  const {text, next} = CAUSE[cause];
  return (
    <Section title="Likely cause">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">{searched ? text : 'It answered without searching your documents.'}</p>
        {next.admin && !isAdmin ? null : <Link to={next.to} className={buttonVariants({variant: 'outline', size: 'sm'})}>{next.label}</Link>}
      </div>
    </Section>
  );
}
