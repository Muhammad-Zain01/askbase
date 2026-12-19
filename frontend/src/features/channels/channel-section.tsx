import type {ReactNode} from 'react';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import type {SectionSave} from './use-section-save';

/**
 * One block of a channel page with its own Save. It holds its own unsaved edits and its own error, so saving it never
 * resets another section and another section's save never resets it.
 */
export function ChannelSection({title, description, actions, dirty, canSave = true, save, onSave, onDiscard, children}: {
  title: string;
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
    <Card>
      <section aria-label={title}>
        <CardHeader title={title} info={description} actions={actions} />
        <form className="space-y-4 p-(--pad)" onSubmit={(event) => { event.preventDefault(); if (dirty && canSave) onSave(); }}>
          <fieldset disabled={saving} className="min-w-0 space-y-4">{children}</fieldset>
          {error && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
          <div className="flex items-center justify-end gap-2">
            <span role="status" className="mr-auto text-xs text-muted">{dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}</span>
            {dirty && <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>Discard changes</Button>}
            <Button type="submit" variant={dirty ? 'primary' : 'outline'} size="sm" loading={saving} disabled={!dirty || !canSave}>
              Save changes
            </Button>
          </div>
        </form>
      </section>
    </Card>
  );
}

/** A block with nothing to save: facts and commands that act at once. */
export function ChannelPanel({title, description, actions, children}: {title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode}) {
  return (
    <Card>
      <section aria-label={title}>
        <CardHeader title={title} info={description} actions={actions} />
        <div className="space-y-4 p-(--pad)">{children}</div>
      </section>
    </Card>
  );
}
