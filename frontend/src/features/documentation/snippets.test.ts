import {describe, expect, it} from 'vitest';
import {requestSamples} from './snippets';

describe('requestSamples', () => {
  const [curl, js, py] = requestSamples({method: 'POST', path: '/api/v1/responses', key: true, body: {question: 'Hi?'}});

  it('sends the key from the environment, never inline', () => {
    expect(curl!.code).toContain('Authorization: Bearer $ASKBASE_API_KEY');
    expect(js!.code).toContain('process.env.ASKBASE_API_KEY');
    expect(py!.code).toContain("os.environ['ASKBASE_API_KEY']");
  });

  it('targets the placeholder host with the JSON body', () => {
    for (const sample of [curl, js, py]) expect(sample!.code).toContain('https://askbase.example.com/api/v1/responses');
    expect(curl!.code).toContain(`-d '{"question":"Hi?"}'`);
  });

  it('omits auth and body for a plain GET', () => {
    const [get] = requestSamples({method: 'GET', path: '/api/v1/public/assistants/org_123'});
    expect(get!.code).not.toContain('Authorization');
    expect(get!.code).not.toContain('-d ');
  });
});
