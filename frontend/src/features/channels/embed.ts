// The addresses and snippet an owner gives to visitors and developers. They are built from the address this page is
// opened at, which is where the backend serves them.
export const hostedUrl = (orgId: string, origin = window.location.origin) => `${origin}/a/${encodeURIComponent(orgId)}`;

export const WIDGET_PATH = '/askbase-widget.js';

export const widgetSnippet = (orgId: string, origin = window.location.origin) => `<script src="${origin}${WIDGET_PATH}" data-assistant="${orgId}" defer></script>`;

export const responsesUrl = (origin = window.location.origin) => `${origin}/api/v1/responses`;
