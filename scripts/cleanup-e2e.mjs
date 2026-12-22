import { readFile } from 'node:fs/promises';
import { createDatabase } from '../packages/database/dist/index.js';
const subjects = JSON.parse(
  await readFile(process.argv[2] ?? '/tmp/taleshelf-e2e-subjects.json', 'utf8'),
);
if (
  !Array.isArray(subjects) ||
  !subjects.every((id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id))
)
  throw new Error('Expected exact E2E fixture subject IDs.');
const issuer = process.env.E2E_ISSUER ?? 'http://localhost:4181/realms/taleshelf';
if (!['localhost', '127.0.0.1'].includes(new URL(issuer).hostname))
  throw new Error('Cleanup is restricted to local test identities.');
const db = createDatabase(process.env.DATABASE_URL);
try {
  const result = await db.$transaction(async (tx) => {
    const where = { issuer, subject: { in: subjects } };
    const fixtures = await tx.user.findMany({ where, select: { id: true } });
    const supportFixtureIds = fixtures.map((fixture) => fixture.id);
    const editorial = await tx.staffAudit.findMany({
      where: {
        actorId: { in: supportFixtureIds },
        action: { in: ['faq.create', 'faq.category.create', 'roadmap.create'] },
      },
      select: { action: true, target: true },
    });
    await tx.supportFaq.deleteMany({
      where: {
        id: { in: editorial.filter((e) => e.action === 'faq.create').map((e) => e.target) },
        category: { name: { startsWith: 'E2E' } },
        question: { startsWith: 'E2E' },
      },
    });
    await tx.supportFaqCategory.deleteMany({
      where: {
        id: {
          in: editorial.filter((e) => e.action === 'faq.category.create').map((e) => e.target),
        },
        name: { startsWith: 'E2E' },
        faqs: { none: {} },
      },
    });
    await tx.roadmapItem.deleteMany({
      where: {
        id: { in: editorial.filter((e) => e.action === 'roadmap.create').map((e) => e.target) },
        title: { startsWith: 'E2E' },
      },
    });
    // Only exact local test identities; remove their public proposals as well as private tickets.
    await tx.supportTicket.deleteMany({ where: { requesterId: { in: supportFixtureIds } } });
    await tx.improvementIdea.deleteMany({ where: { authorId: { in: supportFixtureIds } } });
    await tx.staffAudit.deleteMany({ where: { actorId: { in: supportFixtureIds } } });
    await tx.community.deleteMany({ where: { creatorId: { in: supportFixtureIds } } });
    // Remove threads belonging to fixture-owned reviews before deleting several authors
    // together. Otherwise the author SET NULL and review CASCADE actions can touch the
    // same comment in the opposite order and violate its immediate review foreign key.
    // Comments on anybody else's review remain subject to the normal tombstone rules.
    await tx.reviewComment.deleteMany({
      where: { review: { authorId: { in: fixtures.map((fixture) => fixture.id) } } },
    });
    return tx.user.deleteMany({ where });
  });
  console.log('Removed ' + result.count + ' local E2E application profiles.');
} finally {
  await db.$disconnect();
}
