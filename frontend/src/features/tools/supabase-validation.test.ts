import {expect, it} from 'vitest';
import type {Spec, Target} from '@/lib/api/supabase';
import {checkMapping} from './supabase-validation';

const key = {name: 'code', type: 'text', filter: true, unique: true, output: true, input: false, required: false,
  choices: [], format: 'text', generated: false, default: false, nullable: false};
const target: Target = {columns: [key], action: 'select', id: '1', name: 'slots', kind: 'view', public: true, revision: '1'};
const spec: Spec = {target, label: 'Slots', fields: ['code'], channels: [], mappings: [], public_review: false,
  guidance: '', members: false, order: null, limit: 5};
const filter = {name: 'code', op: 'eq', parameter: 'slot', required: true, fixed: null};

it('requires filters for counts and public selects but permits private unfiltered selects', () => {
  expect(checkMapping(spec).errors).toEqual({});
  expect(checkMapping({...spec, fields: [], target: {...target, action: 'count'}}).errors.filter).toContain('code');
  const shared = {...spec, channels: ['web']};
  expect(checkMapping(shared).errors.review).toBeTruthy();
  expect(checkMapping({...shared, mappings: [{...filter, required: false}]}).errors.filter).toBeTruthy();
  expect(checkMapping({...shared, public_review: true, mappings: [filter]}).errors).toEqual({});
});

it('requires sample inputs only when testing and omits blank optional values', () => {
  expect(checkMapping({...spec, mappings: [filter]}).errors).toEqual({});
  expect(checkMapping({...spec, mappings: [filter]}, {}).errors['sample:code']).toContain('code');
  expect(checkMapping({...spec, mappings: [filter]}, {slot: 'AM-10'}).sample).toEqual({slot: 'AM-10'});
  expect(checkMapping({...spec, mappings: [{...filter, required: false}]}, {slot: ''})).toEqual({errors: {}, sample: {}});
});

it('requires a unique equality filter and at least one assignment on updates', () => {
  const update: Spec = {...spec, target: {...target, action: 'update', kind: 'table', columns: [key,
    {...key, name: 'status', input: true, unique: false, filter: false}]}};
  const set = {name: 'status', fixed: 'closed', op: 'value', required: true, parameter: null};
  expect(checkMapping(update).errors.values).toBeTruthy();
  for (const m of [{...filter, op: 'gt'}, {...filter, required: false}]) {
    expect(checkMapping({...update, mappings: [set, m]}).errors.filter).toContain('Equals');
  }
  expect(checkMapping({...update, mappings: [set, filter]}, {slot: 'ABC'}).errors).toEqual({});
});

it('flags missing assignments and invalid samples beside the affected field', () => {
  const insert: Spec = {...spec, target: {...target, kind: 'table', action: 'insert',
    columns: [{...key, required: true, input: true, filter: false, unique: false, type: 'integer'}]}};
  expect(checkMapping(insert).errors['source:code']).toBeTruthy();
  const assigned = {...insert, mappings: [{...filter, op: 'value'}]};
  expect(checkMapping(assigned, {slot: '1.5'}).errors['sample:code']).toContain('whole number');
  expect(checkMapping(assigned, {slot: '0'}).sample).toEqual({slot: 0});
  expect(checkMapping({...assigned, mappings: [{...filter, op: 'value', required: false}],
    target: {...insert.target, columns: [{...insert.target.columns[0]!, required: false}]}}, {}).errors.values).toBeTruthy();
});

it.each([
  ['date', '2026-02-30', '2026-02-28'],
  ['timestamp', '2026-02-28T12:30', '2026-02-28T12:30Z'],
  ['decimal', '1.2.3', '12.30'],
  ['uuid', 'invalid', '97e0ab6d-b668-4fe3-a435-dfd4f85e7143'],
  ['enum', 'unknown', 'open'],
])('checks %s test values without putting them into a saved mapping', (type, invalid, valid) => {
  const read = {...spec, mappings: [filter], target: {...target, columns: [{...key, type, choices: ['open', 'closed']}]}};
  expect(checkMapping(read, {slot: invalid}).errors['sample:code']).toBeTruthy();
  expect(checkMapping(read, {slot: valid})).toEqual({errors: {}, sample: {slot: valid}});
  expect(checkMapping(read)).toEqual({errors: {}, sample: {}});
});

it('accepts false and zero, and reports a missing fixed value at its field', () => {
  const read = {...spec, mappings: [filter], target: {...target, columns: [{...key, type: 'boolean'}]}};
  expect(checkMapping(read, {slot: 'false'})).toEqual({errors: {}, sample: {slot: false}});
  const fixed = {...filter, parameter: null};
  expect(checkMapping({...read, mappings: [{...fixed, fixed: false}]}).errors).toEqual({});
  expect(checkMapping({...read, mappings: [{...fixed, fixed: ''}]}).errors['fixed:code']).toContain('true or false');
});

it('requires a new audience review within the channel limit after a split', () => {
  const expanded = {...spec, public_review: true, mappings: [filter], channels: Array.from({length: 51}, (_, i) => String(i))};
  expect(checkMapping(expanded).errors.review).toContain('50 channels');
  expect(checkMapping({...expanded, channels: expanded.channels.slice(0, 50)}).errors).toEqual({});
});
