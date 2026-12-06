import { describe, expect, it, vi } from 'vitest';
import { checkRedisWritable } from '../../packages/config/src/health.js';
import { publicError, redactedPath } from '../../apps/api/src/http-errors.js';

describe('HTTP error boundary', () => {
  it('does not turn rejected bodies into 500s or trust arbitrary status fields', () => {
    expect(publicError({ type: 'entity.too.large', status: 413 }).status).toBe(413);
    expect(publicError({ type: 'entity.parse.failed', body: 'private submitted text' })).toEqual({
      status: 400,
      message: 'Ungültiger Anfrageinhalt.',
    });
    expect(publicError({ status: 401, message: 'private backend details' })).toEqual({
      status: 500,
      message: 'Ein interner Fehler ist aufgetreten.',
    });
  });
  it('redacts tokens in calendar, year review and invitation paths', () => {
    for (const path of [
      '/api/calendar/ical/SECRET.ics',
      '/api/year-review/shared/SECRET',
      '/api/invites/SECRET',
      '/api/invites/SECRET/response',
      '/api/INVITES/SECRET/ics',
    ]) {
      expect(redactedPath(path)).not.toContain('SECRET');
      expect(redactedPath(path)).toContain('[token]');
    }
    expect(redactedPath('/api/library')).toBe('/api/library');
  });
});

describe('durable Redis health', () => {
  function store(memory = 'used_memory:100\r\nmaxmemory:1000\r\n') {
    return {
      set: vi.fn(async (..._args: unknown[]) => 'OK'),
      get: vi.fn(async () => 'ready'),
      del: vi.fn(async () => 1),
      info: vi.fn(async () => memory),
    };
  }
  it('requires a write/read round trip and always removes the temporary key', async () => {
    const redis = store();
    await checkRedisWritable(redis);
    expect(redis.del).toHaveBeenCalledWith(redis.set.mock.calls[0]?.[0]);
    redis.get.mockResolvedValue('corrupted');
    await expect(checkRedisWritable(redis)).rejects.toThrow('write probe');
    expect(redis.del).toHaveBeenCalledTimes(2);
  });
  it('fails before Redis is completely full, even though PING could still work', async () => {
    await expect(
      checkRedisWritable(store('used_memory:950\r\nmaxmemory:1000\r\n')),
    ).rejects.toThrow('capacity');
    const redis = store();
    redis.set.mockRejectedValue(new Error('OOM command not allowed'));
    await expect(checkRedisWritable(redis)).rejects.toThrow('OOM');
    expect(redis.del).toHaveBeenCalled();
  });
});
