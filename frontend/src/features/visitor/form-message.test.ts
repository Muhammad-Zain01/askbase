import {describe, expect, it} from 'vitest';
import type {VisitorFormField} from '@/lib/api';
import {formMessage} from './form-message';

const fields: VisitorFormField[] = [
  {label: 'First name', type: 'string', required: true},
  {label: 'Team size', type: 'integer', required: false},
  {label: 'Budget', type: 'number', required: false},
];

describe('a submitted form', () => {
  it('writes one line for each filled field', () => {
    expect(formMessage(fields, {'First name': '  Ada   Lovelace ', 'Team size': '12'})).toEqual({message: 'First name: Ada Lovelace\nTeam size: 12'});
  });

  it('writes a number the way the tool call repeats it', () => {
    expect(formMessage(fields, {'First name': 'Ada', 'Team size': '007', Budget: '3.50'}).message).toBe('First name: Ada\nTeam size: 7\nBudget: 3.5');
  });

  it('names the fields that need a value and sends nothing', () => {
    expect(formMessage(fields, {'First name': ' ', 'Team size': '1.5', Budget: '1,000'})).toEqual({
      errors: {'First name': 'Enter a value.', 'Team size': 'Enter a whole number.', Budget: 'Enter a number, such as 12.5.'},
    });
  });

  it('refuses an empty form and one longer than a message', () => {
    expect(formMessage([{...fields[0]!, required: false}], {})).toEqual({errors: {}, error: 'Fill in at least one field.'});
    const long = formMessage([fields[0]!, {label: 'Notes', type: 'string', required: true}], {'First name': 'a'.repeat(500), Notes: 'b'.repeat(500)});
    expect(long.message).toBeUndefined();
    expect(long.error).toMatch(/1000 characters or fewer/);
  });
});
