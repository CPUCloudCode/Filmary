interface HealthRedis {
  set(key: string, value: string, mode: 'PX', milliseconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
  info(section: string): Promise<string>;
}

/** PING also works during Redis OOM. Readiness needs writable storage and headroom. */
export async function checkRedisWritable(redis: HealthRedis) {
  const key = 'health:' + crypto.randomUUID();
  try {
    await redis.set(key, 'ready', 'PX', 5000);
    if ((await redis.get(key)) !== 'ready') throw new Error('Redis write probe failed');
    const memory = await redis.info('memory');
    const used = Number(/^used_memory:(\d+)/m.exec(memory)?.[1]);
    const maximum = Number(/^maxmemory:(\d+)/m.exec(memory)?.[1]);
    if (maximum > 0 && used >= maximum * 0.9) throw new Error('Redis capacity threshold reached');
  } finally {
    await redis.del(key).catch(() => undefined);
  }
}

export const MAIL_RETENTION_SECONDS = 7 * 24 * 3600;
export const mailRetention = { age: MAIL_RETENTION_SECONDS, count: 500 };
