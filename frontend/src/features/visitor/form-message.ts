// A submitted form is an ordinary question: one "Label: value" line per filled field. The server sends a value to a
// tool only when the visitor stated it, so each value is written exactly as the tool call should repeat it.
import {MAX_QUESTION_LENGTH} from '@/features/chat/conversation';
import type {VisitorFormField} from '@/lib/api';

export type FormValues = Record<string, string>;
export type FormResult = {message: string; errors?: undefined; error?: undefined} | {message?: undefined; errors: FormValues; error?: string};

/** The value as it is sent, or what is wrong with it. Empty means the visitor left it out. */
function read(field: VisitorFormField, raw: string): {value: string; error?: string} {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return field.required ? {value: '', error: 'Enter a value.'} : {value: ''};
  if (field.type === 'string') return {value: text};
  const number = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (field.type === 'integer' && !Number.isSafeInteger(number)) return {value: '', error: 'Enter a whole number.'};
  if (!(Math.abs(number) <= Number.MAX_SAFE_INTEGER)) return {value: '', error: 'Enter a number, such as 12.5.'};
  // 007 and 3.50 become 7 and 3.5, the way the tool call writes them.
  return {value: String(number)};
}

export function formMessage(fields: VisitorFormField[], values: FormValues): FormResult {
  const errors: FormValues = {};
  const lines: string[] = [];
  for (const field of fields) {
    const {value, error} = read(field, values[field.label] ?? '');
    if (error) errors[field.label] = error;
    else if (value) lines.push(`${field.label}: ${value}`);
  }
  if (Object.keys(errors).length) return {errors};
  const message = lines.join('\n');
  if (!message) return {errors, error: 'Fill in at least one field.'};
  if (message.length > MAX_QUESTION_LENGTH) return {errors, error: `Shorten your details to ${MAX_QUESTION_LENGTH} characters or fewer. They are ${message.length} now.`};
  return {message};
}
