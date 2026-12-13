import {Link} from 'react-router';
import {Alert} from '@/ui/alert';
import {Endpoint, LookupTable, ParamTable, Split, type Param} from './api-parts';
import {CodeBlock} from './code-block';
import {BASE_URL, guidePath, type Guide} from './guide';
import {requestSamples} from './snippets';

const EXCHANGE = '7f021630438d4abc91293127594a506a';

const questionBody: Param[] = [
  {name: 'question', type: 'string', required: true, description: <>The visitor’s question. Whitespace is trimmed, and the result must be 1–1,000 characters.</>},
  {name: 'history', type: 'array of message', description: <>Up to 8 earlier messages in chronological order, used to resolve follow-ups such as “and for annual plans?”. Each message has a <code>role</code> of <code>user</code> or <code>assistant</code> and <code>content</code> of 1–4,000 characters. Defaults to an empty list.</>},
  {name: 'previous_exchange_id', type: 'string', description: <>The <code>id</code> of the answer this question follows: 32 lowercase hexadecimal characters. It groups the two into one conversation in Visitors. It does not replace <code>history</code>.</>},
];

const citation: Param[] = [
  {name: 'id', type: 'integer', description: <>The marker number used in the answer text, so <code>[1]</code> refers to the citation with <code>id</code> 1.</>},
  {name: 'score', type: 'number', description: 'Relevance score of the passage for the question. Higher is closer.'},
  {name: 'filename', type: 'string', description: 'The file or page the passage came from.'},
  {name: 'page', type: 'integer | null', description: 'The page number for PDFs, otherwise null.'},
  {name: 'chunk', type: 'integer', description: 'The position of the passage within its document.'},
  {name: 'text', type: 'string', description: 'The passage text.'},
  {name: 'source_title', type: 'string | null', description: 'The title of the website page, when the source is a web page.'},
  {name: 'source_url', type: 'string | null', description: 'The address of the website page, when the source is a web page.'},
  {name: 'document_id', type: 'string | null', description: 'The AskBase document the passage belongs to.'},
  {name: 'source_id', type: 'string | null', description: 'The AskBase source (file upload or website) the document came from.'},
  {name: 'index_version', type: 'string | null', description: 'The indexing settings version that produced the passage.'},
  {name: 'chunk_size', type: 'integer', description: 'The chunk size setting used when the passage was indexed.'},
  {name: 'chunk_overlap', type: 'integer', description: 'The chunk overlap setting used when the passage was indexed.'},
];

const answerFields: Param[] = [
  {name: 'id', type: 'string', description: <>Names this answer. Keep it to send <Link to={guidePath('api/feedback')}>feedback</Link> or to link a follow-up question.</>},
  {name: 'answer', type: 'string', description: <>The text to show the visitor. It can contain citation markers such as <code>[1]</code>.</>},
  {name: 'status', type: 'string', description: <>One of <code>answered</code> (grounded in your documents), <code>conversation</code> (a greeting or thanks that needs no documents) or <code>no_answer</code> (the documents do not say).</>},
  {name: 'citations', type: 'array of citation', description: <>The passages the answer relies on. Empty when the assistant hides sources; the markers are then removed from <code>answer</code> too.</>},
  {name: 'release', type: 'integer', description: 'The number of the live release that produced the answer.'},
];

const answerJson = `{
  "id": "${EXCHANGE}",
  "answer": "The Larkwell trial lasts 21 days. [1]",
  "status": "answered",
  "citations": [
    {
      "id": 1,
      "score": 0.83,
      "document_id": "d_5c1e0a",
      "source_id": null,
      "source_url": null,
      "source_title": null,
      "index_version": "v1",
      "chunk_size": 800,
      "chunk_overlap": 100,
      "filename": "sample-support-handbook.md",
      "page": null,
      "chunk": 3,
      "text": "The Larkwell trial lasts 21 days from sign-up."
    }
  ],
  "release": 2
}`;

const question = {question: 'How long is the Larkwell trial?'};

export const apiGuides: Guide[] = [
  {
    slug: 'api', group: 'Developer API', label: 'Overview', wide: true,
    title: 'API overview',
    summary: 'Ask your published assistant questions from your own server and record whether the answers helped.',
    sections: [
      {id: 'base-url', title: 'Base URL', body: <Split aside={<CodeBlock samples={[{label: 'Base URL', language: 'text', code: `${BASE_URL}/api/v1`}]} />}>
        <p>Every endpoint lives under <code>/api/v1</code> on the address of your own AskBase installation. This documentation uses <code>{BASE_URL}</code> as a placeholder, so replace it with your server’s address.</p>
        <p>Requests are served from your installation, so the API is only as available as the server you run.</p>
      </Split>},
      {id: 'versioning', title: 'Versioning', body: <p>The version is part of the path, currently <code>v1</code>. Fields can be added to responses without a new version, so ignore properties you do not recognize. Removing a field or changing its meaning would ship under a new path.</p>},
      {id: 'format', title: 'Content type', body: <>
        <p>Request and response bodies are JSON. Send <code>Content-Type: application/json</code> with every request that has a body. Responses without content, such as a rating, return <code>204 No Content</code>.</p>
        <Alert tone="info" title="No streaming">An answer is returned as one JSON object once it is complete. Allow a request timeout of at least 30 seconds, because the answer is generated by your model provider while the request is open.</Alert>
      </>},
      {id: 'endpoints', title: 'Endpoints', body: <>
        <LookupTable label="Endpoints" head={['Endpoint', 'Use']} rows={[
          [<Link key="r" to={guidePath('api/responses')}>POST /responses</Link>, 'Ask a question and get a cited answer. Requires an API key.'],
          [<Link key="f" to={guidePath('api/feedback')}>POST /responses/{'{id}'}/feedback</Link>, 'Rate an answer as helpful or unhelpful. Requires an API key.'],
          [<Link key="p" to={guidePath('api/public')}>/public/assistants/…</Link>, 'The calls behind the hosted page and widget. No key.'],
        ]} />
        <p>New here? Create a key in <Link to={guidePath('api/authentication')}>Authentication</Link>, then follow <Link to={guidePath('api/responses')}>Create a response</Link>.</p>
      </>},
    ],
  },
  {
    slug: 'api/authentication', group: 'Developer API', label: 'Authentication', wide: true,
    title: 'Authentication',
    summary: 'The Responses endpoints are authorized by an API key that belongs to one organization.',
    sections: [
      {id: 'create', title: 'Create a key', body: <>
        <p><Link to={guidePath('publishing')}>Publish a release and turn on the assistant</Link>, then open <strong>Assistant → API keys → New key</strong>, name the key and copy it. A key works only while the assistant is on and a release is live.</p>
        <Alert tone="warning" title="Shown once">AskBase displays the full key only when you create it. Store it right away. If it is lost, delete it and create a new one.</Alert>
      </>},
      {id: 'send', title: 'Send the key', body: <Split aside={<CodeBlock samples={[{label: 'Header', language: 'bash', code: 'Authorization: Bearer $ASKBASE_API_KEY'}]} title="Request header" />}>
        <p>Send the key in the <code>Authorization</code> header as a bearer token. Keys start with <code>ab_</code>, for example <code>ab_xxxxxxxxxxxxxxxxxxxx</code>.</p>
        <p>Keep the key on your server, for example in an environment variable named <code>ASKBASE_API_KEY</code>. Never put it in browser code or a mobile app; use the <Link to={guidePath('widget')}>website widget</Link> for those.</p>
      </Split>},
      {id: 'storage', title: 'How keys are stored', body: <p>AskBase stores only a SHA-256 digest of each key and its first ten characters, which the key list shows so you can tell keys apart. The key itself cannot be recovered from the database. Your model provider’s key is a separate credential that is encrypted per organization.</p>},
      {id: 'scope', title: 'What a key can do', body: <p>A key identifies your organization. With it you can ask questions of the live release and rate answers that belong to your organization. It cannot reach the draft, change settings or read documents. Delete a key under <strong>Assistant → API keys</strong> to revoke it immediately.</p>},
      {id: 'failures', title: 'Authentication errors', body: <LookupTable label="Authentication errors" head={['Response', 'Cause']} rows={[
        [<><code>401</code> Send your API key as: …</>, <>The <code>Authorization</code> header is missing, or its scheme is not <code>Bearer</code>.</>],
        [<><code>401</code> The API key is not valid.</>, 'The key is wrong, truncated or has been deleted.'],
        [<><code>404</code> This assistant is not available.</>, 'The key is valid, but the assistant is turned off or has no live release.'],
      ]} />},
    ],
  },
  {
    slug: 'api/responses', group: 'Developer API', label: 'Create a response', wide: true,
    title: 'Create a response',
    summary: 'Ask a question and receive an answer grounded in the live release, with the passages it used.',
    sections: [
      {id: 'create', title: 'Create a response', body: <Endpoint method="POST" path="/api/v1/responses"
        purpose="Answers a question from the live release of your assistant. Each call is saved in Visitors."
        request={requestSamples({method: 'POST', path: '/api/v1/responses', key: true, body: question})}
        response={{label: '200 OK', language: 'json', code: answerJson}} responseLabel="200 OK">
        <ParamTable title="Header parameters" params={[
          {name: 'Authorization', type: 'string', required: true, description: <><code>Bearer</code> followed by your API key.</>},
          {name: 'Content-Type', type: 'string', required: true, description: <>Must be <code>application/json</code>.</>},
        ]} />
        <ParamTable title="Body parameters" params={questionBody} />
        <p>Only the fields above are accepted. Any other field, such as a draft or release selector, is rejected with <code>422</code>, because answers always come from the live release.</p>
      </Endpoint>},
      {id: 'response', title: 'Response', body: <Split aside={<CodeBlock samples={[{label: 'No evidence', language: 'json', code: `{
  "id": "0c9e8b7a6d5f4e3d2c1b0a9f8e7d6c5b",
  "answer": "I could not find that in the documents.",
  "status": "no_answer",
  "citations": [],
  "release": 2
}`}]} title="A question the documents do not answer" />}>
        <p>A successful call returns <code>200</code>, including when the documents do not contain the answer: check <code>status</code>, not only the HTTP code.</p>
        <ParamTable title="Response fields" params={answerFields} fields />
      </Split>},
      {id: 'citations', title: 'Citation object', body: <Split>
        <p>Each item in <code>citations</code> describes one passage. Show <code>filename</code> and <code>text</code> to let readers verify the answer.</p>
        <ParamTable title="Citation fields" params={citation} fields />
      </Split>},
      {id: 'follow-ups', title: 'Follow-up questions', body: <Split aside={<CodeBlock samples={[{label: 'JSON', language: 'json', code: `{
  "question": "And for annual plans?",
  "history": [
    { "role": "user", "content": "How long is the Larkwell trial?" },
    { "role": "assistant", "content": "The Larkwell trial lasts 21 days. [1]" }
  ],
  "previous_exchange_id": "${EXCHANGE}"
}`}]} title="Request body" />}>
        <p>AskBase does not keep a conversation for you. Send the earlier messages in <code>history</code> so the assistant can resolve references, and set <code>previous_exchange_id</code> to the <code>id</code> of the last answer so Visitors shows the exchanges as one conversation.</p>
      </Split>},
    ],
  },
  {
    slug: 'api/feedback', group: 'Developer API', label: 'Rate a response', wide: true,
    title: 'Rate a response',
    summary: 'Record whether an answer helped. The rating appears next to the exchange in Visitors.',
    sections: [
      {id: 'rate', title: 'Rate a response', body: <Endpoint method="POST" path="/api/v1/responses/{exchange_id}/feedback"
        purpose="Stores a helpful or unhelpful rating for an answer. A later rating replaces the earlier one."
        request={requestSamples({method: 'POST', path: `/api/v1/responses/${EXCHANGE}/feedback`, key: true, body: {value: 'up'}})}
        response={{label: '204', language: 'text', code: 'HTTP/1.1 204 No Content'}} responseLabel="204 No Content">
        <ParamTable title="Path parameters" params={[
          {name: 'exchange_id', type: 'string', required: true, description: <>The <code>id</code> returned when the question was answered. It must belong to your organization.</>},
        ]} />
        <ParamTable title="Header parameters" params={[
          {name: 'Authorization', type: 'string', required: true, description: <><code>Bearer</code> followed by your API key.</>},
          {name: 'Content-Type', type: 'string', required: true, description: <>Must be <code>application/json</code>.</>},
        ]} />
        <ParamTable title="Body parameters" params={[
          {name: 'value', type: '"up" | "down"', required: true, description: <><code>up</code> for helpful, <code>down</code> for unhelpful.</>},
        ]} />
      </Endpoint>},
      {id: 'result', title: 'Result', body: <LookupTable label="Feedback results" head={['Status', 'Meaning']} rows={[
        [<code key="a">204</code>, 'The rating is saved. There is no response body, so do not parse JSON.'],
        [<code key="b">404</code>, <>The exchange <code>id</code> is unknown for your organization, or the assistant is off.</>],
        [<code key="c">409</code>, 'The answer is still being generated. Wait for the response to finish before rating it.'],
        [<code key="d">422</code>, <><code>value</code> is missing or is not <code>up</code> or <code>down</code>.</>],
      ]} />},
    ],
  },
  {
    slug: 'api/public', group: 'Developer API', label: 'Public chat endpoints', wide: true,
    title: 'Public chat endpoints',
    summary: 'The calls the hosted page and website widget make for visitors. They need no API key.',
    sections: [
      {id: 'about', title: 'Public endpoints', body: <>
        <Alert tone="info" title="Prefer Responses for servers">These endpoints serve browsers on the hosted page and in the widget. They are limited per visitor address instead of per key. For your own backend, use <Link to={guidePath('api/responses')}>Create a response</Link>.</Alert>
        <p>Replace <code>ORG_ID</code> with your organization’s ID, shown in the hosted link under <strong>Assistant → Sharing</strong>. Like the key endpoints, they answer only from the live release and return <code>404</code> while the assistant is off.</p>
      </>},
      {id: 'get-assistant', title: 'Get the assistant', body: <Endpoint method="GET" path="/api/v1/public/assistants/{org_id}"
        purpose="Returns the assistant’s display name and whether it shows sources."
        request={requestSamples({method: 'GET', path: '/api/v1/public/assistants/ORG_ID'})}
        response={{label: '200 OK', language: 'json', code: '{\n  "name": "Example Inc.",\n  "show_sources": true\n}'}} responseLabel="200 OK">
        <ParamTable title="Path parameters" params={[{name: 'org_id', type: 'string', required: true, description: 'The organization’s ID.'}]} />
        <ParamTable title="Response fields" fields params={[
          {name: 'name', type: 'string', description: 'The organization’s name.'},
          {name: 'show_sources', type: 'boolean', description: 'Whether answers include citations.'},
        ]} />
      </Endpoint>},
      {id: 'chat', title: 'Ask a question', body: <Endpoint method="POST" path="/api/v1/public/assistants/{org_id}/chat"
        purpose="Answers a visitor’s question. The body and response match Create a response."
        request={requestSamples({method: 'POST', path: '/api/v1/public/assistants/ORG_ID/chat', body: question})}
        response={{label: '200 OK', language: 'json', code: answerJson}} responseLabel="200 OK">
        <ParamTable title="Path parameters" params={[{name: 'org_id', type: 'string', required: true, description: 'The organization’s ID.'}]} />
        <ParamTable title="Body parameters" params={questionBody} />
        <p>The response has the <Link to={`${guidePath('api/responses')}#response`}>same fields</Link> as Create a response.</p>
      </Endpoint>},
      {id: 'public-feedback', title: 'Rate an answer', body: <Endpoint method="POST" path="/api/v1/public/assistants/{org_id}/answers/{exchange_id}/feedback"
        purpose="Stores a visitor’s rating. The body and results match Rate a response."
        request={requestSamples({method: 'POST', path: `/api/v1/public/assistants/ORG_ID/answers/${EXCHANGE}/feedback`, body: {value: 'down'}})}
        response={{label: '204', language: 'text', code: 'HTTP/1.1 204 No Content'}} responseLabel="204 No Content">
        <ParamTable title="Path parameters" params={[
          {name: 'org_id', type: 'string', required: true, description: 'The organization’s ID.'},
          {name: 'exchange_id', type: 'string', required: true, description: <>The <code>id</code> of the answer.</>},
        ]} />
        <ParamTable title="Body parameters" params={[{name: 'value', type: '"up" | "down"', required: true, description: <><code>up</code> or <code>down</code>.</>}]} />
      </Endpoint>},
      {id: 'presence', title: 'Presence signal', body: <p>The chat page also posts to <code>/api/v1/public/assistants/{'{org_id}'}/answers/{'{exchange_id}'}/presence</code> with <code>opened</code> and <code>revision</code> so the Visitors page can show which chats are open. It returns <code>204</code>. It is internal to the hosted page and widget, so integrations do not need it.</p>},
    ],
  },
  {
    slug: 'api/errors', group: 'Developer API', label: 'Errors', wide: true,
    title: 'Errors',
    summary: 'Failures use standard HTTP status codes and a small JSON body. Check the status before reading the body.',
    sections: [
      {id: 'shape', title: 'Error object', body: <Split aside={<>
        <CodeBlock samples={[{label: '401', language: 'json', code: '{\n  "detail": "The API key is not valid."\n}'}]} title="Error response" />
        <CodeBlock samples={[{label: '422', language: 'json', code: `{
  "detail": [
    {
      "loc": ["body", "question"],
      "msg": "String should have at least 1 character",
      "type": "string_too_short"
    }
  ]
}`}]} title="Validation error" />
      </>}>
        <p>Errors return <code>Content-Type: application/json</code> with a single <code>detail</code> property. For most failures <code>detail</code> is a human-readable string that is safe to log. Error text never includes your documents, prompts, keys or the model provider’s own messages.</p>
        <p>Validation failures (<code>422</code>) instead return <code>detail</code> as a list. Each item has <code>loc</code> (where the problem is), <code>msg</code> and <code>type</code>.</p>
      </Split>},
      {id: 'codes', title: 'Status codes', body: <LookupTable label="Status codes" head={['Status', 'Meaning']} rows={[
        [<code key="200">200</code>, <>The request succeeded. For questions, also read <code>status</code>: <code>no_answer</code> still returns <code>200</code>.</>],
        [<code key="204">204</code>, 'The request succeeded and has no body (ratings).'],
        [<code key="401">401</code>, <>The <code>Authorization</code> header is missing or malformed, or the key is not valid.</>],
        [<code key="404">404</code>, <>The assistant is off or has no live release (<code>This assistant is not available.</code>), or the exchange does not exist for your organization.</>],
        [<code key="409">409</code>, 'The answer to rate is still being generated.'],
        [<code key="422">422</code>, 'A field is missing, too long, of the wrong type, or not allowed. Fix the request before retrying.'],
        [<code key="429">429</code>, <>Rate limit reached. Wait for the next window; see <Link to={guidePath('api/rate-limits')}>Rate limits</Link>.</>],
        [<code key="502">502</code>, 'The model provider failed (rejected key, insufficient credits, or an upstream error). The owner should check provider settings in AskBase.'],
        [<code key="503">503</code>, 'A required service, such as the vector database or rate-limit store, is unavailable. Retry later with backoff.'],
      ]} />},
      {id: 'retry', title: 'What to retry', body: <p>Retry <code>429</code>, <code>502</code> and <code>503</code> with exponential backoff. Do not retry <code>401</code>, <code>404</code> or <code>422</code> without changing something: the same request fails the same way. A retried question is a new question, so it is saved and counted again.</p>},
    ],
  },
  {
    slug: 'api/rate-limits', group: 'Developer API', label: 'Rate limits', wide: true,
    title: 'Rate limits',
    summary: 'Questions spend model calls, so each caller is limited to a fixed number of requests per minute.',
    sections: [
      {id: 'limits', title: 'Limits', body: <Split aside={<CodeBlock samples={[{label: '429', language: 'json', code: '{\n  "detail": "Too many questions. Wait a minute and try again."\n}'}]} title="Rate-limited response" />}>
        <p>AskBase counts requests in fixed 60-second windows, shared by every API process. The default is <strong>20 requests per window</strong>. The administrator of the installation changes it with <code>VISITOR_RATE_LIMIT</code> in <code>.env</code>.</p>
        <LookupTable label="Rate-limit scopes" head={['Caller', 'Counted per']} rows={[
          [<code key="k">Authorization key</code>, <>One shared counter for the key across <code>POST /responses</code> and its feedback endpoint.</>],
          [<code key="p">Public endpoints</code>, <>The visitor’s IP address, organization and endpoint kind. Questions and ratings have separate counters.</>],
        ]} />
      </Split>},
      {id: 'exceeded', title: 'When you exceed the limit', body: <>
        <p>The request is refused with <code>429</code> and is not answered or saved. The counter resets when the window ends, so wait up to a minute before retrying.</p>
        <Alert tone="info" title="No rate-limit headers">Responses do not include <code>Retry-After</code> or remaining-quota headers. Track your own request rate and back off on <code>429</code>.</Alert>
        <p>If the counter store is unreachable, requests fail with <code>503</code> rather than bypassing the limit.</p>
      </>},
    ],
  },
];
