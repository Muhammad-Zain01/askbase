import {Globe, Plug} from 'lucide-react';
import {useState} from 'react';
import {Link} from 'react-router';
import type {Integration} from '@/lib/api/tools';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {SheetClose, SheetContent} from '@/ui/sheet';

interface Choices {
  integrations: Integration[];
  active?: Integration;
  selected: string;
  choose: (id: string) => void;
  busy?: boolean;
}

export function ToolChoices({integrations, active, selected, choose, busy}: Choices) {
  const connected = integrations.filter((item) => item.connected);
  if (!connected.length) {
    return (
      <EmptyState
        icon={<Plug aria-hidden />}
        title="No connected integrations"
        description="Connect and test Firecrawl or Context.dev in Settings to add a web page reader."
      >
        <Link className={buttonVariants()} to="/settings#integrations">
          Connect an integration
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      <fieldset disabled={busy} className="min-w-0 space-y-2">
        <legend className="flex items-center gap-2 text-sm font-medium">
          <Globe className="size-4 text-muted" aria-hidden /> Web page reader
        </legend>
        <p className="mb-4 text-xs text-muted">
          Read an approved URL in draft chat or a single-page import. Each request sends the URL to the provider and may use credits.
        </p>
        {connected.map((item) => {
          const added = item.id === active?.id;
          const disabled = added || !item.verified;
          return (
            <label
              key={item.id}
              className={cn(
                'flex items-start gap-3 rounded-lg border border-border p-3 text-sm',
                !disabled && 'cursor-pointer hover:bg-fg/[0.02] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent',
                selected === item.id && 'border-accent bg-accent/5',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.name}</span>
                {item.verified && <span className="mt-0.5 block [overflow-wrap:anywhere] text-xs text-muted">{item.origins.join(', ')}</span>}
              </span>
              {disabled ? (
                <Badge tone={added ? 'success' : 'warning'}>{added ? 'Added' : 'Needs test'}</Badge>
              ) : (
                <input type="radio" name="web-tool" className="mt-1 accent-primary" checked={selected === item.id} onChange={() => choose(item.id)} />
              )}
            </label>
          );
        })}
      </fieldset>
      <Link className="text-sm text-fg underline" to="/settings#integrations">
        Connect or test integrations
      </Link>
    </div>
  );
}

export function AddToolDrawer({
  integrations,
  active,
  busy,
  error,
  onAdd,
}: {
  integrations: Integration[];
  active?: Integration;
  busy: boolean;
  error: string;
  onAdd: (item: Integration) => void;
}) {
  const [selected, choose] = useState('');
  const available = integrations.filter((item) => item.connected && item.verified && item.id !== active?.id);
  const choice = available.find((item) => item.id === selected);
  return (
    <SheetContent
      title="Add tool"
      description="Choose a tool from your connected integrations."
      footer={
        available.length > 0 && (
          <>
            <SheetClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </SheetClose>
            <Button disabled={!choice} loading={busy} onClick={() => choice && onAdd(choice)}>
              {active ? 'Switch provider' : 'Add tool'}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <ToolChoices integrations={integrations} active={active} selected={selected} choose={choose} busy={busy} />
        {active && choice && (
          <Alert>
            Switching to {choice.name} replaces {active.name} for web page reads. Both integrations stay connected.
          </Alert>
        )}
        {active && !available.length && (
          <p role="status" className="text-sm text-muted">
            All verified tools are already added.
          </p>
        )}
      </div>
    </SheetContent>
  );
}
