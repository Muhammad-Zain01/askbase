import type {Spec, Target, Value} from '@/lib/api/supabase';

type Column = Target['columns'][number];

export function typed(value: string, type: string): Value {
  if ((type === 'integer' || type === 'number') && value.trim() && Number.isFinite(Number(value))) return Number(value);
  if (type === 'boolean' && ['true', 'false'].includes(value)) return value === 'true';
  return value;
}

export function formatHint(c: Column) {
  switch (c.type) {
    case 'enum': return 'Choose one of ' + c.choices.join(', ') + '.';
    case 'integer': return 'Enter a whole number.';
    case 'number': return 'Enter a number.';
    case 'boolean': return 'Enter true or false.';
    case 'decimal': return 'Use a decimal such as 12.50.';
    case 'date': return 'Use YYYY-MM-DD, such as 2026-04-15.';
    case 'timestamp': return 'Include the time zone, for example 2026-04-15T09:30:00Z.';
    case 'uuid': return 'Use a UUID with hyphens.';
    default: return '';
  }
}

function matches(c: Column, value: Value) {
  switch (c.type) {
    case 'integer': return Number.isSafeInteger(value);
    case 'number': return typeof value === 'number' && Math.abs(value) < 2 ** 53;
    case 'boolean': return typeof value === 'boolean';
    case 'decimal': return /^-?\d{1,30}(\.\d{1,18})?$/.test(String(value));
    case 'enum': return c.choices.includes(String(value));
    case 'date': return /^\d{4}-\d\d-\d\d$/.test(String(value)) && Number.isFinite(Date.parse(String(value))) &&
      new Date(String(value)).toISOString().startsWith(String(value));
    case 'timestamp': return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)$/.test(String(value)) &&
      Number.isFinite(Date.parse(String(value)));
    case 'uuid': return /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(String(value));
    default: return true;
  }
}

// Samples belong to a test only. The server validates every definition and execution independently.
export function checkMapping(spec: Spec, samples?: Record<string, string>) {
  const {action, columns} = spec.target;
  const errors: Record<string, string> = {};
  const sample: Record<string, Value> = {};
  const names = new Set<string>();
  const update = action === 'update';
  const write = update || action === 'insert' || action === 'rpc';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._()-]{0,47}$/.test(spec.label)) {
    errors.label = 'Start with a letter or number. Use letters, numbers, spaces, periods, underscores, parentheses or hyphens.';
  }
  if (action === 'select' && !spec.fields.length) errors.fields = 'Choose at least one field to return.';
  if (spec.fields.length > 20) errors.fields = 'Return at most 20 fields.';
  if (spec.channels.length && !spec.public_review) errors.review = 'Review the inputs and outputs for anonymous use before continuing.';
  if (spec.channels.length > 50) errors.review = 'Select at most 50 channels for a new review.';
  const filters = spec.mappings.filter(m => m.op !== 'value');
  const eligible = columns.filter(c => c.filter && (!update || c.unique)).map(c => c.name);
  if ((update || action === 'count' || (action === 'select' && spec.channels.length)) &&
      !filters.some(m => m.required && eligible.includes(m.name) && (!update || m.op === 'eq'))) {
    const reason = update ? 'Updates need a unique filter set to Equals.' :
      action === 'count' ? 'Counts need a required filter.' : 'Public chat reads need a required filter.';
    errors.filter = reason + (eligible.length
      ? ' Choose a fixed value or ask the user and keep Required input checked for ' + eligible.join(' or ') + '.'
      : ' Ask the project administrator to approve a suitable filter.');
  }
  if (filters.length > 12) errors.filter = 'Choose at most 12 filters.';
  let assignment = false;
  for (const c of columns) {
    const m = spec.mappings.find(v => v.name === c.name);
    if (c.required && !m) errors['source:' + c.name] = 'Choose how to supply ' + c.name + '.';
    if (!m) continue;
    const param = m.parameter;
    if (param !== null) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(param)) {
        errors['parameter:' + c.name] = 'Start with a letter and use up to 40 letters, numbers or underscores.';
      } else if (names.has(param)) errors['parameter:' + c.name] = 'Choose a different name for each input.';
      else if (names.size >= 12) errors['parameter:' + c.name] = 'Ask for at most 12 inputs. Omit this field or use a fixed value.';
      names.add(param);
      if (samples) {
        const raw = Object.hasOwn(samples, param) ? samples[param] : undefined;
        if (!raw?.trim()) {
          if (m.required) errors['sample:' + c.name] = 'Enter a test value for ' + c.name + '.';
          continue;
        }
        const value = typed(raw, c.type);
        if (!matches(c, value)) errors['sample:' + c.name] = formatHint(c);
        else sample[param] = value;
      }
    } else if (m.fixed === null || !String(m.fixed).trim() || !matches(c, m.fixed)) {
      errors['fixed:' + c.name] = 'Enter a fixed value for ' + c.name + '. ' + formatHint(c);
    }
    if (m.op === 'value') assignment = true;
  }
  if (write && !assignment) errors.values = samples ? 'Supply at least one value to preview this change.' : 'Choose at least one field to set.';
  return {errors, sample};
}
