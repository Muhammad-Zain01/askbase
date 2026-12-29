import {DRAFT} from '@/features/versions/target';
import type {ExpectedTool, ToolSetting} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Field, Input} from '@/ui/input';
import {Select, type SelectOption} from '@/ui/select';
import {useToolSettings} from './use-evaluation-data';

const NONE = 'none';
const GONE = 'No longer available';

interface Props {value: ExpectedTool | null; onChange: (value: ExpectedTool | null) => void}

/** The tool a correct reply uses and the details it must send, out of the tools the Draft has. */
export function ExpectedToolFields(props: Props) {
  const tools = useToolSettings(DRAFT);
  return (
    <>
      <ExpectedToolChoice {...props} tools={tools.data} />
      {tools.error ? <Alert tone="danger" title="Could not load the tools">{tools.error}</Alert> : null}
    </>
  );
}

/** `tools` is missing while they load, and then nothing is said about a saved tool yet. */
export function ExpectedToolChoice({value, onChange, tools}: Props & {tools?: ToolSetting[]}) {
  const tool = tools?.find((item) => item.key === value?.key);
  const options: SelectOption[] = [
    {value: NONE, label: 'None'},
    ...(value && !tool ? [{value: value.key, label: value.label}] : []),
    ...(tools ?? []).map((item) => ({value: item.key, label: item.label, detail: item.app ?? undefined})),
  ];
  const known = new Set(tool?.fields.map((field) => field.name));
  // A detail the tool no longer has stays visible, so a person can clear it.
  const fields = value ? [...(tool?.fields ?? []), ...Object.keys(value.details).filter((name) => !known.has(name)).map((name) => ({name, label: name}))] : [];

  return (
    <>
      <Field label="Expected tool" optional error={value && tools && !tool ? GONE : undefined}>
        {(props) => (
          <Select {...props} value={value?.key ?? NONE} disabled={!tools} options={options}
            onValueChange={(key) => {
              const chosen = tools?.find((item) => item.key === key);
              if (key !== value?.key) onChange(chosen ? {key, label: chosen.label, details: {}} : null);
            }} />
        )}
      </Field>
      {value && fields.length ? (
        <fieldset className="space-y-3 rounded-xl bg-background p-4">
          <legend className="sr-only">Details to send</legend>
          <p className="text-xs text-muted">Details to send. An empty one is not checked.</p>
          {fields.map(({name, label}) => (
            <Field key={name} label={label}>
              {(props) => (
                <Input {...props} maxLength={1000} disabled={!tool} value={value.details[name] ?? ''}
                  onChange={(event) => onChange({...value, details: {...value.details, [name]: event.target.value}})} />
              )}
            </Field>
          ))}
        </fieldset>
      ) : null}
    </>
  );
}
