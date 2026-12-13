import type {Sample} from './code-block';
import {BASE_URL} from './guide';

/** The same request in cURL, JavaScript and Python. `key` adds the API key header; `body` is sent as JSON. */
export function requestSamples({method, path, key = false, body}: {method: string; path: string; key?: boolean; body?: unknown}): Sample[] {
  const url = BASE_URL + path;
  const json = body === undefined ? undefined : JSON.stringify(body);
  const curl = [
    `curl -X ${method} "${url}"`,
    ...(key ? ['  -H "Authorization: Bearer $ASKBASE_API_KEY"'] : []),
    ...(json ? ['  -H "Content-Type: application/json"', `  -d '${json}'`] : []),
  ].join(' \\\n');

  const jsHeaders = [
    ...(key ? ['    Authorization: `Bearer ${process.env.ASKBASE_API_KEY}`,'] : []),
    ...(json ? ['    "Content-Type": "application/json",'] : []),
  ];
  const js = [
    `const response = await fetch("${url}", {`,
    `  method: "${method}",`,
    ...(jsHeaders.length ? ['  headers: {', ...jsHeaders, '  },'] : []),
    ...(json ? [`  body: JSON.stringify(${json}),`] : []),
    '});',
    'if (!response.ok) throw new Error(`AskBase HTTP ${response.status}`);',
    ...(method === 'POST' && path.endsWith('/feedback') ? [] : ['const data = await response.json();']),
  ].join('\n');

  const pyHeaders = [
    ...(key ? ['        "Authorization": f"Bearer {os.environ[\'ASKBASE_API_KEY\']}",'] : []),
  ];
  const py = [
    ...(key ? ['import os', ''] : []),
    'import requests',
    '',
    'response = requests.request(',
    `    "${method}",`,
    `    "${url}",`,
    ...(pyHeaders.length ? ['    headers={', ...pyHeaders, '    },'] : []),
    ...(json ? [`    json=${json},`] : []),
    '    timeout=30,',
    ')',
    'response.raise_for_status()',
    ...(method === 'POST' && path.endsWith('/feedback') ? [] : ['data = response.json()']),
  ].join('\n');

  return [
    {label: 'cURL', language: 'bash', code: curl},
    {label: 'JavaScript', language: 'javascript', code: js},
    {label: 'Python', language: 'python', code: py},
  ];
}
