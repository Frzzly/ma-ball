const KEY = 'maball.deviceId';

let cached: string | undefined;

/** 32 hex chars. getRandomValues also works on plain-http LAN pages, unlike randomUUID. */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * A random id for this browser, kept in localStorage so every tab shares it.
 * The server allows one player per id: a second tab takes over the first one.
 * Unlike an IP address it stays unique behind NAT, proxies and tunnels.
 */
export function deviceId(): string {
  if (cached) return cached;
  try {
    const stored = localStorage.getItem(KEY);
    if (stored && /^[0-9a-f]{32}$/.test(stored)) return (cached = stored);
    cached = randomId();
    localStorage.setItem(KEY, cached);
  } catch {
    // Storage blocked: this tab gets its own id and simply counts as a new device.
    cached ??= randomId();
  }
  return cached;
}
