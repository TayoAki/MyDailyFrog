const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_IPV4 = /^(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./;
const PRIVATE_IPV6 = /^\[(::1\]|f[cd]|fe[89ab])/;
const PRIVATE_NAME = /^[^.]+$|\.(localhost|local|lan|internal|home\.arpa)$/;

/** This device, the network at home or at work, or a private tunnel such as Tailscale. */
function isPrivate(host: string): boolean {
  if (host.startsWith('[')) return PRIVATE_IPV6.test(host);
  return IPV4.test(host) ? PRIVATE_IPV4.test(host) : PRIVATE_NAME.test(host);
}

/**
 * Turns what was typed into the address of a server. "frog.example.com" and "https://frog.example.com/" both work.
 * Access tokens and notebooks only leave the own network encrypted. Android and iOS cannot check that for us,
 * because a server at home rarely has a certificate.
 */
export function serverAddress(input: string): { base: string } | { problem: string } {
  const text = input.trim();
  const scheme = /^([a-z][a-z\d+.-]*):\/\//i.exec(text)?.[1]?.toLowerCase();
  try {
    if (!text || (scheme && scheme !== 'http' && scheme !== 'https')) throw new Error();
    const url = new URL(scheme ? text : `http://${text}`);
    const host = url.hostname.toLowerCase();
    if (!host) throw new Error();
    if (scheme === 'http' && !isPrivate(host)) return { problem: 'Use an address that starts with https://. Without it, others could read your notebooks on the way.' };
    const secure = scheme ? scheme === 'https' : !isPrivate(host);
    return { base: `${secure ? 'https' : 'http'}://${url.host}${url.pathname.replace(/\/+$/, '')}` };
  } catch {
    return { problem: 'Enter the address of your server, for example https://frog.example.com.' };
  }
}
