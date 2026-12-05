import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { MailJob } from './mail.js';

/** Remove queued private content on deletion, including jobs from older releases. */
export async function purgeMailJobs(redis: Redis, userId: string, email: string | null) {
  const queue = new Queue<MailJob>('notification-mail', { connection: redis });
  queue.on('error', () => undefined);
  const states = ['waiting', 'delayed', 'failed', 'completed', 'prioritized'] as const;
  try {
    const counts = await queue.getJobCounts(...states);
    const count = Object.values(counts).reduce((total, value) => total + value, 0);
    // Read backwards so removing a page does not shift unread earlier pages.
    for (let end = count - 1; end >= 0; end -= 100) {
      const jobs = await queue.getJobs([...states], Math.max(0, end - 99), end);
      for (const job of jobs)
        if (job.data.recipientId === userId || (email && job.data.to === email))
          await job.remove().catch(() => undefined); // A newly active job checks the recipient at delivery.
    }
  } finally {
    await queue.close();
  }
}
