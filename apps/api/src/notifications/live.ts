import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { Response } from 'express';
import { listenToChannel } from '@taleshelf/database';
import { ENV, LOG, type Environment, type Logger } from '../platform.js';

const CHANNEL = 'taleshelf_notices';
/** Browser tabs of one account; further tabs keep polling. */
const STREAMS_PER_USER = 6;
/** Upper bound for the whole process, far above what one instance normally serves. */
const STREAMS_MAX = 5000;
/** Shorter than the usual idle timeouts of proxies and mobile networks. */
const HEARTBEAT_MS = 25_000;
/** The browser reconnects afterwards, which checks the session again. */
const LIFETIME_MS = 15 * 60_000;

export type NoticeSignal = 'new' | 'change';
const signalPattern = /^([0-9a-f-]{36}):(new|change)$/;

/** `<user id>:new|change`, as sent by the triggers on notifications and friend requests. */
export function parseSignal(payload: string): { userId: string; signal: NoticeSignal } | null {
  const match = signalPattern.exec(payload);
  return match ? { userId: match[1]!, signal: match[2] as NoticeSignal } : null;
}

/**
 * Tells open tabs that their notifications changed (server-sent events). A signal carries no
 * content: the tab then loads the numbers through the normal, checked endpoints. The database
 * sends the signals, so notices created by the worker arrive too, whichever instance a tab is
 * connected to.
 */
@Injectable()
export class LiveNotices implements OnModuleDestroy {
  private readonly streams = new Map<string, Set<Response>>();
  private count = 0;
  private closed = false;
  private listener: ReturnType<typeof listenToChannel> | null = null;
  constructor(
    @Inject(ENV) private readonly env: Environment,
    @Inject(LOG) private readonly log: Logger,
  ) {}

  /** Keeps the response open. False when there is no room: the tab goes on polling. */
  open(userId: string, res: Response) {
    const own = this.streams.get(userId) ?? new Set<Response>();
    if (this.closed || own.size >= STREAMS_PER_USER || this.count >= STREAMS_MAX) return false;
    this.start();
    own.add(res);
    this.streams.set(userId, own);
    this.count++;
    res.status(200);
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    // no-transform keeps proxies from compressing, and so from holding back, the stream.
    res.setHeader('cache-control', 'no-store, no-transform');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders();
    res.write('retry: 5000\n\nevent: ready\ndata: 1\n\n');
    const heartbeat = setInterval(() => res.write(':\n\n'), HEARTBEAT_MS);
    const end = setTimeout(() => res.end(), LIFETIME_MS);
    res.on('error', () => undefined);
    res.once('close', () => {
      clearInterval(heartbeat);
      clearTimeout(end);
      own.delete(res);
      if (!own.size && this.streams.get(userId) === own) this.streams.delete(userId);
      this.count--;
    });
    return true;
  }
  private send(targets: Iterable<Response>, signal: NoticeSignal) {
    for (const res of targets)
      if (!res.writableEnded) res.write('event: notice\ndata: ' + signal + '\n\n');
  }
  private start() {
    this.listener ??= listenToChannel(this.env.DATABASE_URL, CHANNEL, {
      onMessage: (payload) => {
        const parsed = parseSignal(payload);
        if (parsed) this.send(this.streams.get(parsed.userId) ?? [], parsed.signal);
      },
      // Signals during an interruption are lost, so everyone looks again.
      onReady: (reconnected) => {
        if (reconnected) for (const own of this.streams.values()) this.send(own, 'new');
      },
      onError: (error) =>
        this.log.warn({ errorType: error.name }, 'Live notices interrupted; reconnecting'),
    });
  }
  /** Runs before the server closes: open streams would keep it from shutting down. */
  async onModuleDestroy() {
    this.closed = true;
    for (const own of this.streams.values()) for (const res of own) res.end();
    await this.listener?.close();
  }
}
