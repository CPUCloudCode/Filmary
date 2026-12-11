import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';

const LEASE_SECONDS = 60;
const RENEW_INTERVAL_MS = 10_000;

/** Renew and release only the current owner's lease. A failed renewal stops the owner. */
export async function acquireLease(redis: Redis, key: string) {
  const token = randomBytes(24).toString('hex');
  if ((await redis.set(key, token, 'EX', LEASE_SECONDS, 'NX')) !== 'OK') return null;
  let lost = false;
  const heartbeat = setInterval(() => {
    void redis
      .eval(
        "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('EXPIRE',KEYS[1],ARGV[2]) end return 0",
        1,
        key,
        token,
        LEASE_SECONDS,
      )
      .then((value) => {
        if (Number(value) !== 1) lost = true;
      })
      .catch(() => {
        lost = true;
      });
  }, RENEW_INTERVAL_MS);
  heartbeat.unref();
  return {
    async owned() {
      return !lost && (await redis.get(key).catch(() => null)) === token;
    },
    async release() {
      lost = true;
      clearInterval(heartbeat);
      await redis
        .eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
          1,
          key,
          token,
        )
        .catch(() => undefined);
    },
  };
}
