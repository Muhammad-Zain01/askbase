import {useState, type FormEvent} from 'react';
import {DRAFT, type Target} from '@/features/versions/target';
import {TargetSelect} from '@/features/versions/target-select';
import {errorMessage} from '@/lib/api/http';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {FormSheet} from '@/ui/form-sheet';
import {Field} from '@/ui/input';

/** Chooses what to test: the Draft or a version. */
export function RunDialog({approved, onRun, onClose}: {
  /** How many questions a run asks. */
  approved: number;
  onRun: (target: Target) => Promise<void>;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<Target>(DRAFT);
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
    <FormSheet title="Run evaluation" description={approved ? `Asks ${pluralize(approved, 'approved question')}. Model calls are paid.` : undefined}
      action="Run evaluation" busy={starting} disabled={!approved} onSubmit={(event) => void start(event)} onClose={onClose}>
      {approved ? (
        <Field label="Test" hint={target === DRAFT ? 'Uploads wait until the run finishes.' : undefined}>
          {(props) => <TargetSelect {...props} value={target} onValueChange={setTarget} />}
        </Field>
      ) : <Alert tone="info">Approve a question first.</Alert>}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FormSheet>
  );
}
