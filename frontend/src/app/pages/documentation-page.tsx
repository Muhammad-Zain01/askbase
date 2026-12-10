import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {responsesUrl, widgetSnippet} from '@/features/assistant/embed';
import {CopyField} from '@/features/assistant/copy-field';
import {useOrgId} from '@/features/organizations/organization-context';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

function Code({children}: {children: string}) {
  return <pre className="overflow-x-auto rounded-md border border-border bg-surface-alt px-3 py-2.5 font-mono text-xs leading-relaxed">{children}</pre>;
}

function Row({name, children}: {name: string; children: ReactNode}) {
  return (
    <tr className="border-t border-border align-top">
      <td className="py-2 pr-4 font-mono text-xs font-medium">{name}</td>
      <td className="py-2 text-sm text-muted">{children}</td>
    </tr>
  );
}

/** How to use the assistant from code: the response endpoint, its keys and errors, and the widget. */
export function DocumentationPage() {
  const orgId = useOrgId();
  const url = responsesUrl();
  const curl = `curl ${url} \\
  -H "Authorization: Bearer $ASKBASE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"question": "How long do I have to return an item?"}'`;
  const answer = `{
  "id": "9f2c…",
  "answer": "You can return items within 30 days. [1]",
  "status": "answered",
  "citations": [{"id": 1, "filename": "returns.md", "text": "…", "page": null, "chunk": 0, "score": 0.83}],
  "release": 3
}`;
  const rating = `curl ${url}/ANSWER_ID/feedback \\
  -H "Authorization: Bearer $ASKBASE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"value": "down"}'`;
  const script = `const response = await fetch("${url}", {
  method: "POST",
  headers: {Authorization: \`Bearer \${process.env.ASKBASE_API_KEY}\`, "Content-Type": "application/json"},
  body: JSON.stringify({question: "How long do I have to return an item?"}),
});
const {answer, status, citations, release} = await response.json();`;

  return (
    <ScrollPage>
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="Documentation" description="Ask the assistant from your own code, or put it on a website." />

        <Card>
          <CardHeader title="Response endpoint" description="Send questions from your server using a response API key. The endpoint answers from the live release." />
          <CardContent className="space-y-4">
            <p className="text-sm text-muted">
              Create a key under{' '}
              <Link to="/assistant" className="font-medium text-primary underline-offset-4 hover:underline">
                Assistant
              </Link>{' '}
              and send it as a bearer token. The assistant must be on.
            </p>
            <CopyField label="POST" value={url} />
            <Code>{curl}</Code>
            <Code>{script}</Code>
            <div>
              <h4 className="mb-1.5 text-sm font-semibold">Request body</h4>
              <table className="w-full">
                <tbody>
                  <Row name="question">The question, up to 1000 characters.</Row>
                  <Row name="history">Optional. The earlier messages of the conversation, up to 8, each with a role (user or assistant) and content. Send them to let a follow-up question refer back.</Row>
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="mb-1.5 text-sm font-semibold">Response</h4>
              <Code>{answer}</Code>
              <table className="mt-2 w-full">
                <tbody>
                  <Row name="id">Names the answer. Send it back to rate the answer (below).</Row>
                  <Row name="answer">The answer text. The assistant's source visibility setting controls inline markers and citations.</Row>
                  <Row name="status">answered means the documents support the answer. conversation covers greetings and similar replies. no_answer means there was insufficient evidence.</Row>
                  <Row name="citations">The supporting passages. This list is empty when source visibility is off.</Row>
                  <Row name="release">The number of the release that answered.</Row>
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="mb-1.5 text-sm font-semibold">Rating an answer</h4>
              <p className="mb-2 text-sm text-muted">
                Tell the assistant whether an answer helped. Ratings show up on the Visitors page. A new rating replaces the earlier one. A successful request returns HTTP 204.
              </p>
              <Code>{rating}</Code>
            </div>
            <div>
              <h4 className="mb-1.5 text-sm font-semibold">Errors</h4>
              <table className="w-full">
                <tbody>
                  <Row name="401">The key is missing, wrong or deleted.</Row>
                  <Row name="404">The assistant is off, or nothing is published.</Row>
                  <Row name="422">The body is not valid.</Row>
                  <Row name="429">Too many questions from this key. Wait a minute.</Row>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Widget" description="A chat button for any website you list under Allowed websites." />
          <CardContent className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>Publish a release and turn on the assistant.</li>
              <li>Add the website origin in Assistant → Allowed websites.</li>
              <li>Paste this snippet before the closing body tag on the page.</li>
            </ol>
            <CopyField label="Snippet" multiline value={widgetSnippet(orgId)} />
            <p className="text-sm text-muted">
              The hosted link at <span className="font-mono text-xs">/a/{orgId}</span> needs no setup and can be opened from anywhere.
            </p>
          </CardContent>
        </Card>
      </div>
    </ScrollPage>
  );
}
