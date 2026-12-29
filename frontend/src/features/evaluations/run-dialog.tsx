import {useState, type FormEvent} from 'react';
import {DRAFT, type Target} from '@/features/versions/target';
import {TargetSelect} from '@/features/versions/target-select';
import type {ToolSetting} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {FormSheet} from '@/ui/form-sheet';
import {Field} from '@/ui/input';
import {paidFor} from './labels';
import {useToolSettings} from './use-evaluation-data';

/** Names the tools that will change real data, so nobody starts such a run without knowing. */
export function RealTools({tools}: {tools: ToolSetting[]}) {
  const real = tools.filter((tool) => tool.changes_data && tool.mode === 'real').map((tool) => tool.label);
  if (!real.length) return null;
  return (
    <Alert tone="warning">
      <strong>{new Intl.ListFormat('en').format(real)}</strong> {real.length === 1 ? 'is' : 'are'} on Real. This run changes real data.
    </Alert>
  );
}

/** Chooses what to test: the Draft or a version. */
export function RunDialog({approved, onRun, onClose}: {
  /** How many questions a run asks. */
  approved: number;
  onRun: (target: Target) => Promise<void>;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<Target>(DRAFT);
  const tools = useToolSettings(target);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  const start = async (event: FormEvent) => {
    event.preventDefault();
    setStarting(true);
    setError('');
    try {
      await onRun(target);
    } catch (caught) {
      setError(errorMessage(caught));
      setStarting(false);
    }
  };

  return (
    <FormSheet title="Run evaluation" description={approved ? `Asks ${pluralize(approved, 'approved question')}. ${paidFor(tools.data ?? [])}` : undefined}
      action="Run evaluation" busy={starting} disabled={!approved || !tools.data} onSubmit={(event) => void start(event)} onClose={onClose}>
      {approved ? (
        <Field label="Test" hint={target === DRAFT ? 'Uploads wait until the run finishes.' : undefined}>
          {(props) => <TargetSelect {...props} value={target} onValueChange={setTarget} />}
        </Field>
      ) : <Alert tone="info">Approve a question first.</Alert>}
      {approved && tools.data ? <RealTools tools={tools.data} /> : null}
      {tools.error ? <Alert tone="danger" title="Could not load the tools">{tools.error}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FormSheet>
  );
}
