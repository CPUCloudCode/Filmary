import pg from 'pg';

const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 30_000;
/** A connection the network dropped silently only shows when something is sent over it. */
const PROBE_MS = 60_000;
const PROBE_TIMEOUT_MS = 10_000;

/**
 * Listens to one PostgreSQL channel on a connection of its own and reconnects on its own.
 * `onReady` also runs after every reconnect: signals sent in between are lost.
 */
export function listenToChannel(
  connectionString: string,
  channel: string,
  handlers: {
    onMessage: (payload: string) => void;
    onReady?: (reconnected: boolean) => void;
    onError?: (error: Error) => void;
  },
): { close: () => Promise<void> } {
  let client: pg.Client | null = null;
  let timer: NodeJS.Timeout | null = null;
  let probe: NodeJS.Timeout | null = null;
  let closed = false;
  let connectedBefore = false;
  let delay = RETRY_MIN_MS;

  const drop = (from: pg.Client, error?: Error) => {
    if (client !== from) return;
    client = null;
    if (probe) clearInterval(probe);
    probe = null;
    void from.end().catch(() => undefined);
    if (closed) return;
    if (error) handlers.onError?.(error);
    timer = setTimeout(() => void connect(), delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  };
  const connect = async () => {
    timer = null;
    const next = new pg.Client({
      connectionString,
      keepAlive: true,
      connectionTimeoutMillis: 5000,
      query_timeout: PROBE_TIMEOUT_MS,
    });
    client = next;
    next.on('error', (error) => drop(next, error));
    next.on('end', () => drop(next));
    next.on('notification', (message) => {
      if (message.channel === channel) handlers.onMessage(message.payload ?? '');
    });
    try {
      await next.connect();
      await next.query('LISTEN ' + pg.escapeIdentifier(channel));
    } catch (error) {
      drop(next, error as Error);
      return;
    }
    if (closed || client !== next) return;
    delay = RETRY_MIN_MS;
    probe = setInterval(() => {
      next.query('SELECT 1').catch((error: Error) => drop(next, error));
    }, PROBE_MS);
    handlers.onReady?.(connectedBefore);
    connectedBefore = true;
  };
  void connect();

  return {
    close: async () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (probe) clearInterval(probe);
      const current = client;
      client = null;
      await current?.end().catch(() => undefined);
    },
  };
}
