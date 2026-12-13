import {Braces, CircleAlert, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {responsesUrl} from '@/features/assistant/embed';
import {Reference} from './reference';
import {CodeSample} from './code-sample';
import {guidePath, origin, type Guide} from './guide';

const url = responsesUrl(origin);

export const apiGuides: Guide[] = [
  {
    slug: 'api', group: 'Developer API', label: 'Responses', icon: Braces,
    title: 'Responses API',
    summary: 'Send a question from your server and receive an answer from the live release. The API key identifies the organization.',
    sections: [
      {id: 'authentication', title: 'Authentication', body: <>
        <p><Link to={guidePath('publishing')}>Publish and enable the assistant</Link>, then select <strong>Assistant → API keys → New key</strong>. Copy the key when it appears. You can only see it once.</p>
        <p>Store it on your server as <code>ASKBASE_API_KEY</code> and send it as a bearer token. Keep it out of browser code. Your model provider key is a separate credential.</p>
      </>},
      {id: 'request', title: 'Ask a question', body: <>
        <p>Send JSON to <code>POST /api/v1/responses</code>. Use your AskBase server address if it differs from the one below.</p>
        <CodeSample label="cURL">{`curl "${url}" \\
  -H "Authorization: Bearer $ASKBASE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"question":"How long is the Larkwell trial?"}'`}</CodeSample>
        <CodeSample label="Node.js · ES module">{`const response = await fetch("${url}", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + process.env.ASKBASE_API_KEY,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({ question: "How long is the Larkwell trial?" })
});
if (!response.ok) throw new Error("AskBase HTTP " + response.status);
const { answer } = await response.json();
console.log(answer);`}</CodeSample>
      </>},
      {id: 'parameters', title: 'Request fields', body: <>
        <Reference rows={{
          question: 'Required. A nonblank string of up to 1,000 characters.',
          history: 'Optional. Up to eight earlier messages in chronological order. Each has a role of user or assistant and content of 1–4,000 characters.',
          previous_exchange_id: 'Optional. The previous response ID, a 32-character lowercase hexadecimal string. It groups follow-ups in Visitors.',
        }} />
        <p>Send <code>history</code> for context even when you include <code>previous_exchange_id</code>. The ID alone only links the conversation.</p>
      </>},
      {id: 'response', title: 'Response body', body: <>
        <p>A successful request returns HTTP 200. This example uses the sample handbook and shows a shortened citation.</p>
        <CodeSample label="JSON">{`{
  "id": "7f021630438d4abc91293127594a506a",
  "answer": "The Larkwell trial lasts 21 days. [1]",
  "status": "answered",
  "citations": [
    { "id": 1, "filename": "sample-support-handbook.md", "page": null }
  ],
  "release": 1
}`}</CodeSample>
        <Reference rows={{
          id: 'Keep this exchange ID for follow-ups and feedback.',
          answer: 'The text to display to the visitor.',
          status: 'answered indicates a supported answer, conversation covers replies such as greetings, and no_answer means there was insufficient evidence.',
          citations: 'Supporting passages and source details. When sources are hidden the list is empty and the answer has no citation markers.',
          release: 'The number of the live release that answered the question.',
        }} />
      </>},
    ],
  },
  {
    slug: 'api/feedback', group: 'Developer API', label: 'Feedback', icon: ThumbsUp,
    title: 'Rate an answer',
    summary: 'Record whether a visitor found an answer helpful. The latest rating appears alongside the exchange in Visitors.',
    sections: [
      {id: 'feedback', title: 'Submit feedback', body: <>
        <p>Use <code>POST /api/v1/responses/{'{exchange_id}'}/feedback</code> with the same bearer key. Set <code>EXCHANGE_ID</code> to the <code>id</code> returned by the <Link to={guidePath('api')}>Responses API</Link>.</p>
        <CodeSample label="cURL">{`curl -i "${url}/$EXCHANGE_ID/feedback" \\
  -H "Authorization: Bearer $ASKBASE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"value":"up"}'`}</CodeSample>
        <p>Send <code>up</code> for helpful or <code>down</code> for unhelpful. A new rating replaces the previous value.</p>
      </>},
      {id: 'result', title: 'Check the result', body: <p>On success the server returns <code>204 No Content</code>. Skip JSON parsing for this response. For other status codes, see <Link to={guidePath('api/errors')}>errors and limits</Link>.</p>},
    ],
  },
  {
    slug: 'api/errors', group: 'Developer API', label: 'Errors & limits', icon: CircleAlert,
    title: 'Errors and rate limits',
    summary: 'Check the HTTP status before reading the response. A valid question with insufficient evidence still returns HTTP 200 with the status no_answer.',
    sections: [
      {id: 'errors', title: 'HTTP status codes', body: <Reference rows={{
        401: 'Check that the Authorization header contains a valid bearer key and that the key has not been revoked.',
        404: 'Check for a live release and an enabled assistant. For feedback, verify the exchange ID belongs to this organization.',
        422: 'Check required fields, lengths and allowed values. Remove extra fields such as a draft or release selector.',
        429: 'The key has reached its request limit. Pause before retrying.',
        502: 'The model provider failed. Check the provider settings and service availability.',
        503: 'A required service is unavailable. Retry later and check the server if the problem persists.',
      }} />},
      {id: 'limits', title: 'Rate limits', body: <p>By default, a key can make 20 requests per minute across questions and feedback. The installation sets the limit with <code>VISITOR_RATE_LIMIT</code>. After a 429 response, wait a minute before trying again.</p>},
    ],
  },
];
