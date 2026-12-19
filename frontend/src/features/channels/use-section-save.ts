import {useState} from 'react';
import {errorMessage} from '@/lib/api';

export type SectionSave = ReturnType<typeof useSectionSave>;

/** What a section knows about its own save: whether one is running, whether the last one worked, and why one failed. */
export function useSectionSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  /** Runs one save. Nothing else on the page is read or written, so no other section is touched. */
  async function run(save: () => Promise<void>) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await save();
      setJustSaved(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return {saving, error, justSaved, run, reset: () => { setError(''); setJustSaved(false); }, edited: () => setJustSaved(false)};
}
