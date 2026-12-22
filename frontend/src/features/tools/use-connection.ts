import {useLayoutEffect, useRef, useState} from 'react';
import {errorMessage} from '@/lib/api';
import type {Method} from '@/lib/api/tools';
import {nextId, type ApiRows, type Parameter} from './connection-input';
import {draftOf, fromJson, isBlank, toJson, type Draft} from './connection-json';

interface Initial {
  url: string;
  rows: Parameter[];
  names: Record<number, string>;
  headers: number[];
  fields: string[];
  /** The names of the headers whose secret is already stored, by row. */
  savedHeaders: Record<number, string>;
}
const EMPTY: Initial = {url: '', rows: [], names: {}, headers: [], fields: [], savedHeaders: {}};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * One Custom API definition, shown as a form and as JSON. The form holds it: `write` turns the form into text and
 * `apply` puts edited text back. Secret values stay in the form's own inputs and never enter the text.
 */
export function useConnection({method, setMethod, initial = EMPTY}: {method: Method; setMethod: (method: Method) => void; initial?: Initial}) {
  const form = useRef<HTMLFormElement>(null);
  const [rows, setRows] = useState(initial.rows);
  const [headers, setHeaders] = useState(initial.headers);
  const [url, setUrl] = useState(initial.url);
  const [names, setNames] = useState(initial.names);
  const [fields, setFields] = useState({key: 0, initial: initial.fields});
  const [text, setText] = useState('');
  /** The text that matches the form. Only a difference from it needs applying. */
  const [written, setWritten] = useState('');
  const [problem, setProblem] = useState('');
  const [filled, setFilled] = useState<{draft: Draft; ids: number[]}>();
  const current: ApiRows = {method, parameters: rows, headers};

  // These inputs keep their own text, and their rows exist only once the new state is on the page.
  useLayoutEffect(() => {
    if (!filled) return;
    const {draft, ids} = filled;
    const put = (name: string, value: string) => {
      const input = form.current?.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.value = value;
    };
    put('name', draft.name);
    put('description', draft.description);
    ids.forEach((id, index) => put('header' + id, draft.headers[index]!));
    draft.parameters.forEach(({sample}, index) => put('sample' + (index + 1), sample));
  }, [filled]);

  function edit(value: string) {
    setText(value);
    setProblem('');
  }

  function write() {
    const draft = draftOf(new FormData(form.current!), current);
    const value = isBlank(draft) ? '' : toJson(draft);
    setWritten(value);
    edit(value);
  }

  /** A header that keeps its name keeps its row, and so the secret typed or stored for it. */
  function headerIds(wanted: string[]) {
    const typed = new FormData(form.current!);
    const known = Object.entries(initial.savedHeaders).map(([id, name]) => ({id: Number(id), name}));
    const used = [...headers, ...known.map(({id}) => id)];
    return wanted.map((name) => {
      const row = headers.find((id) => same(String(typed.get('header' + id) ?? ''), name))
        ?? known.find((saved) => !headers.includes(saved.id) && same(saved.name, name))?.id;
      if (row) return row;
      const added = nextId(used);
      used.push(added);
      return added;
    });
  }

  /** Puts edited text into the form and returns its rows. Text that cannot be read sets `problem` and changes nothing. */
  function apply(): ApiRows | null {
    if (!text.trim() || text === written) return current;
    let draft: Draft;
    try {
      draft = fromJson(text);
    } catch (caught) {
      setProblem(errorMessage(caught));
      return null;
    }
    const ids = headerIds(draft.headers);
    const parameters = draft.parameters.map(({type, place, optional}, index): Parameter => ({id: index + 1, type, place, optional}));
    setMethod(draft.method);
    setUrl(draft.url);
    setRows(parameters);
    setNames(Object.fromEntries(draft.parameters.map(({name}, index) => [index + 1, name])));
    setHeaders(ids);
    setFields({key: fields.key + 1, initial: draft.fields});
    setFilled({draft, ids});
    setWritten(text);
    return {method: draft.method, parameters, headers: ids};
  }

  return {
    form, current, url, setUrl, rows, setRows, names, setNames, headers, setHeaders, fields,
    text, edited: text !== written, problem, setProblem, edit, write, apply,
  };
}
