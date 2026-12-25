export function validWebsiteUrl(value: string): boolean {
  const address = value.trim();
  // URL() also accepts inputs it can repair, such as an extra slash before the host.
  const authority = /^https?:\/\/([^/?#]+)/i.exec(address)?.[1];
  if (!authority || /[@%]/.test(authority)) return false;
  // eslint-disable-next-line no-control-regex -- The crawler rejects embedded control characters.
  if (/[\s\x00-\x1f\\]/u.test(address)) return false;

  try {
    const {hostname, port} = new URL(address);
    const labels = hostname.replace(/\.$/, '').split('.');
    return !port && (hostname.startsWith('[') || (
      labels.length > 1 && labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
    ));
  } catch {
    return false;
  }
}

/** A web address as people say it: without the scheme, and without the slash that ends a bare host or a path. */
export const shortUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/^([^?#]*)\/$/, '$1');
