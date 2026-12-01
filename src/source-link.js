const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const reservedHost = /(?:^|\.)(?:example\.(?:com|net|org)|home\.arpa|localhost|local|internal|invalid|example|test|onion|alt)$/;
const uri = /^https:\/\/([^/?#]+)(?:\/[A-Za-z0-9._~%!$&'()*+,;=:@/-]*)?(?:\?[a-z_]+=[0-9]{1,10})?(?:#[A-Za-z0-9._~%!$&'()*+,;=:@/?-]*)?$/;

// Only assign hrefs made by this parser. Links are opened by the visitor.
export function sourceLink(input) {
  if (typeof input !== 'string' || input.length > 512 || /[^\x21-\x7e]/.test(input)) return null;
  const match = uri.exec(input);
  if (!match || match[1].length > 253 || !hostname.test(match[1]) || /%(?![\da-f]{2})|%(?:[01][\da-f]|7f|5c|2f)/i.test(input)) return null;
  try {
    const url = new URL(input);
    const canadaId = url.hostname === 'www.pc.gc.ca' &&
      url.pathname === '/apps/dfhd/page_fhbro_eng.aspx' && /^\?id=\d{1,10}$/.test(url.search);
    const parkId = /^(?:www\.)?parks\.ca\.gov$/.test(url.hostname) &&
      url.pathname === '/' && /^\?page_id=\d{1,10}$/.test(url.search);
    if ((!url.search && /^\/+$/.test(url.pathname)) || (url.search && !canadaId && !parkId) ||
        url.hostname !== match[1].toLowerCase() ||
        reservedHost.test(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}
