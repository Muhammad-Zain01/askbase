import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Tile, TileFooter, TileHeader} from '@/ui/tile';
import type {SectionSave} from './use-section-save';

/**
 * One block of a channel page with its own Save. It holds its own unsaved edits and its own error, so saving it never
 * resets another section and another section's save never resets it.
 */
export function ChannelSection({title, single = false, description, actions, dirty, canSave = true, save, onSave, onDiscard, children}: {
  title: string;
  /** The only field already names the section, so its label is the heading and `title` is for screen readers. */
  single?: boolean;
  description?: ReactNode;
  actions?: ReactNode;
  dirty: boolean;
  /** False while the edit is not valid. */
  canSave?: boolean;
  save: SectionSave;
  onSave: () => void;
  onDiscard: () => void;
  children: ReactNode;
}) {
  const {saving, justSaved, error} = save;
  return (
    <Tile aria-label={title}>
      {!single && <TileHeader title={title} info={description} actions={actions} />}
      <form onSubmit={(event) => { event.preventDefault(); if (dirty && canSave) onSave(); }}>
        <fieldset disabled={saving} className={cn('min-w-0 space-y-4', single && '[&_.field-name]:min-h-8 [&_.field-name]:text-base [&_.field-name]:font-semibold [&_.field-name]:tracking-tight')}>{children}</fieldset>
        {error && <Alert className="mt-4" tone="danger" title="Changes were not saved">{error}</Alert>}
        {/* Nothing to save, nothing to show. */}
        <TileFooter className={cn(!dirty && !justSaved && 'hidden')}>
          <span role="status" className="mr-auto text-xs text-muted max-sm:basis-full">{dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}</span>
          {dirty && <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>Discard changes</Button>}
          <Button type="submit" variant={dirty ? 'primary' : 'outline'} size="sm" loading={saving} disabled={!dirty || !canSave}>
            Save changes
          </Button>
        </TileFooter>
      </form>
    </Tile>
  );
}

/** A block with nothing to save: facts and commands that act at once. */
export function ChannelPanel({title, description, actions, children}: {title: string; description?: ReactNode; actions?: ReactNode; children?: ReactNode}) {
  return (
    <Tile aria-label={title}>
      <TileHeader title={title} info={description} actions={actions} />
      {children && <div className="space-y-4">{children}</div>}
    </Tile>
  );
}

/** Short fields side by side, two in a row when there is room. */
export const FieldPair = ({children}: {children: ReactNode}) => <div className="@container"><div className="grid gap-4 @2xl:grid-cols-2">{children}</div></div>;
