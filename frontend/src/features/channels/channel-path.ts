/** A channel's own page. */
export const channelPath = (id: string) => `/channels/${encodeURIComponent(id)}`;

/** Where owners try a saved widget, over a website when one is given. */
export const widgetTestPath = (id: string, website?: string) =>
  `${channelPath(id)}/test${website ? `?${new URLSearchParams({url: website})}` : ''}`;
