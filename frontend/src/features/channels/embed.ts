// The addresses and snippet an owner gives to visitors and developers. Each channel has its own, named by its id. They
// are built from the address this page is opened at, which is where the backend serves them.
export const hostedUrl = (channelId: string, origin = window.location.origin) => `${origin}/a/${encodeURIComponent(channelId)}`;

export const WIDGET_PATH = '/askbase-widget.js';

export const widgetSnippet = (channelId: string, origin = window.location.origin) => `<script src="${origin}${WIDGET_PATH}" data-assistant="${channelId}" defer></script>`;

export const responsesUrl = (origin = window.location.origin) => `${origin}/api/v1/responses`;
