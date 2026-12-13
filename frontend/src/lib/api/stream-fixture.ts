export function streamFixture(body: unknown) {
  if (!body || typeof body !== 'object' || !('answer' in body)) return JSON.stringify(body);
  const {answer, ...data} = body;
  const content = [
    {type: 'text', text: answer},
    {type: 'custom', name: 'askbase.answer', data},
  ];
  return [
    {type: 'run.started'},
    {type: 'message.completed', messageId: 'm', role: 'assistant', content},
    {type: 'run.completed', content, finishReason: 'stop'},
  ]
    .map(
      (event, i) =>
        'data: ' +
        JSON.stringify({
          ...event,
          protocolVersion: 3,
          runId: 'run',
          phaseId: 'phase',
          eventId: String(i),
          logicalSequence: i + 1,
          sequence: i + 1,
          timestamp: '2026-12-13T00:00:00Z',
        }) +
        '\n\n',
    )
    .join('');
}
