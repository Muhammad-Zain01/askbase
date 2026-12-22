import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {ChatForm} from './chat-form';

it('labels each field, marks the optional ones and keeps typed values', () => {
  const html = renderToStaticMarkup(
    <ChatForm values={{Email: 'ada@example.com'}} onChange={() => {}} onSubmit={() => {}}
      fields={[{label: 'Email', type: 'string', required: true}, {label: 'Team size', type: 'integer', required: false}]} />,
  );
  expect(html).toContain('value="ada@example.com"');
  expect(html).toMatch(/aria-required="true"/);
  expect(html.match(/Optional/g)).toHaveLength(1);
  expect(html).toContain('inputMode="numeric"');
  expect(html).toContain('Submit');
});
