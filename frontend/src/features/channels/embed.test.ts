import {describe, expect, it} from 'vitest';
import {hostedUrl, responsesUrl, widgetSnippet} from './embed';

describe('embed addresses', () => {
  it('are built from the address the app is served at', () => {
    expect(hostedUrl('abc', 'https://ask.example.com')).toBe('https://ask.example.com/a/abc');
    expect(responsesUrl('https://ask.example.com')).toBe('https://ask.example.com/api/v1/responses');
    expect(widgetSnippet('abc', 'https://ask.example.com')).toBe('<script src="https://ask.example.com/askbase-widget.js" data-assistant="abc" defer></script>');
  });
});
