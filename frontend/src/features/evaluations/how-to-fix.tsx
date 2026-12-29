import {Link} from 'react-router';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {appPath, connectorPath, KNOWLEDGE_PATH} from '@/features/tools/tool-path';
import type {Result} from '@/lib/api/evaluations';
import {buttonVariants} from '@/ui/button-variants';
import {CAUSE} from './labels';
import {Section} from './section';

/** The page of a tool by the key a question saves. A web tool can move between apps, so it opens all tools. */
function toolPath(key: string): string {
  const [kind = '', id = ''] = key.split('.');
  if (kind === 'knowledge') return KNOWLEDGE_PATH;
  if (kind === 'web') return '/tools';
  return kind === 'api' ? connectorPath({id}) : appPath(kind);
}

function Step({text, link}: {text: string; link?: {to: string; label: string}}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm">{text}</p>
      {link ? <Link to={link.to} className={buttonVariants({variant: 'outline', size: 'sm'})}>{link.label}</Link> : null}
    </div>
  );
}

/** What a person can change so that the question passes. Documents are named only when they explain the answer. */
export function HowToFix({result}: {result: Pick<Result, 'cause' | 'problems' | 'expected_tool' | 'tested'>}) {
  const isAdmin = useIsAdmin();
  const cause = result.cause ? CAUSE[result.cause] : null;
  const tool = result.problems.includes('tool') ? result.expected_tool : null;
  if (!cause && !tool) return null;
  return (
    <Section title="How to fix it">
      {cause ? (
        <Step text={result.tested?.searched ? cause.text : 'It answered without searching your documents.'}
          link={cause.next.admin && !isAdmin ? undefined : cause.next} />
      ) : null}
      {tool ? <Step text="Edit the tool’s instructions." link={isAdmin ? {to: toolPath(tool.key), label: `Open ${tool.label}`} : undefined} /> : null}
    </Section>
  );
}
