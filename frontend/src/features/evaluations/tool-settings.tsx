import {useState} from 'react';
import {SettingsRow} from '@/features/settings/settings-row';
import type {ToolMode, ToolSetting, ToolSettingChange} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {Tile, TileHeader} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {MODE} from './labels';

type Save = (key: string, change: ToolSettingChange) => Promise<ToolSetting>;

/** What an evaluation does with each tool of the agent. A choice is saved at once. Members read it. */
export function ToolSettings({loaded, editable, onSave}: {loaded: ToolSetting[]; editable: boolean; onSave: Save}) {
  const [tools, setTools] = useState(loaded);
  const save: Save = async (key, change) => {
    const saved = await onSave(key, change);
    setTools((rows) => rows.map((tool) => (tool.key === key ? saved : tool)));
    return saved;
  };
  return (
    <Tile>
      <TileHeader title="Tools in tests" info="On Practice, the agent picks the tool and fills in the details, but nothing is sent. The report shows what it tried." />
      <div className="divide-y divide-border">
        {tools.map((tool) => <ToolRow key={tool.key} tool={tool} editable={editable} onSave={save} />)}
      </div>
    </Tile>
  );
}

function ToolRow({tool, editable, onSave}: {tool: ToolSetting; editable: boolean; onSave: Save}) {
  // A choice that still needs a confirmation or a text.
  const [open, setOpen] = useState<ToolMode | null>(null);
  const [reply, setReply] = useState(tool.reply ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const mode = open ?? tool.mode;

  const save = async (change: ToolSettingChange) => {
    setSaving(true);
    setError('');
    try {
      const saved = await onSave(tool.key, change);
      setReply(saved.reply ?? '');
      setOpen(null);
      toast.success(`${tool.label} saved`);
    } catch (caught) {
      setError(errorMessage(caught));
    }
    setSaving(false);
  };
  const choose = (next: ToolMode) => {
    setError('');
    if (next === 'reply' || (next === 'real' && tool.changes_data)) setOpen(next);
    else void save({mode: next});
  };
  const cancel = () => { setOpen(null); setReply(tool.reply ?? ''); setError(''); };
  const confirming = open === 'real';

  return (
    <SettingsRow label={tool.label} hint={tool.app}>
      {(props) => tool.mode === null || tool.choices.length < 2 ? (
        <output {...props} className="flex min-h-9 items-center text-sm text-muted">{tool.mode === null ? 'Not tested' : MODE[tool.mode]}</output>
      ) : (
        <>
          <Select {...props} value={mode ?? undefined} disabled={!editable || saving} onValueChange={(value) => choose(value as ToolMode)}
            options={tool.choices.map((value) => ({value, label: MODE[value]}))} />
          {tool.reset && !open ? <p className="text-xs text-warning">The key or tool changed. Back to Practice.</p> : null}
          {mode === 'reply' ? (
            <div className="space-y-2">
              <Textarea aria-label={`Reply of ${tool.label}`} placeholder="What the agent gets back, such as: No customer found" value={reply} disabled={!editable || saving}
                onChange={(event) => setReply(event.target.value)} />
              {editable && (open || reply !== (tool.reply ?? '')) ? (
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" disabled={saving} onClick={cancel}>Cancel</Button>
                  <Button size="sm" loading={saving} disabled={!reply.trim()} onClick={() => void save({mode: 'reply', reply})}>Save reply</Button>
                </div>
              ) : null}
            </div>
          ) : null}
          {error && !confirming ? <Alert tone="danger">{error}</Alert> : null}
          {confirming ? (
            <ConfirmSheet title={`Use Real for ${tool.label}?`} description="Every run will add or change real records. Use a test account."
              action="Use Real" busy={saving} error={error} onClose={cancel} onConfirm={() => void save({mode: 'real', confirmed: true})} />
          ) : null}
        </>
      )}
    </SettingsRow>
  );
}
