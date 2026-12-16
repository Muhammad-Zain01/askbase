export function streamFixture(body: unknown, status: number): Response {
  if (body === undefined) return new Response(null, {status});
  if (!body || typeof body !== 'object' || !('answer' in body)) return Response.json(body, {status});
  const {answer, ...data} = body;
  const content = [
    {type: 'text', text: answer},
    {type: 'custom', name: 'askbase.answer', data},
  ];
  const frames = [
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
  return new Response(frames, {status, headers: {'Content-Type': 'text/event-stream'}});
}
