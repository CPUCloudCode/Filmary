import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  developerClientInput,
  developerClientLimit,
  developerTokenLimit,
  developerTokenPrefix,
  type DeveloperTokenInput,
  type DeveloperTokenView,
  developerScope,
  developerTesterLimit,
  type DeveloperClientInput,
  type DeveloperClientSettings,
  type DeveloperClientView,
  type DeveloperGrantView,
} from '@taleshelf/contracts';
import type { DeveloperClient, Prisma } from '@taleshelf/database';
import { DB, LOG, type Logger, type PrismaClient } from '../platform.js';
import { activeSanction } from '../users/sanctions.js';
import { credential, digest } from './credentials.js';

const DAY = 86_400_000;
/** Matches the access token lifetime in oauth.service.ts. */
const ACCESS_MS = 600_000;
const clientView = {
  id: true,
  createdAt: true,
  name: true,
  environment: true,
  type: true,
  redirectUris: true,
  scopes: true,
  testers: {
    orderBy: { slot: 'asc' },
    select: { slot: true, inviteExpiresAt: true, user: { select: { username: true } } },
  },
} as const satisfies Prisma.DeveloperClientSelect;
type ClientView = Prisma.DeveloperClientGetPayload<{ select: typeof clientView }>;

const activeGrant = () => ({ codeUsed: true, expiresAt: { gt: new Date() } });

function toClient(
  { testers, scopes, createdAt, ...client }: ClientView,
  connections = 0,
): DeveloperClientView {
  return {
    ...client,
    createdAt: createdAt.toISOString(),
    connections,
    scopes: developerScope.array().parse(scopes),
    testers: testers
      .filter((tester) => tester.user || (tester.inviteExpiresAt?.getTime() ?? 0) > Date.now())
      .map(({ slot, user, inviteExpiresAt }) => ({
        slot,
        username: user?.username ?? null,
        inviteExpiresAt: inviteExpiresAt?.toISOString() ?? null,
      })),
  };
}

export async function lockClient(db: Prisma.TransactionClient, id: string) {
  // All changes to a client's grants, configuration and testers serialize here.
  await db.$queryRaw`SELECT id FROM "DeveloperClient" WHERE id = ${id}::uuid FOR UPDATE`;
  return db.developerClient.findUnique({ where: { id } });
}

export async function canAuthorize(
  db: Prisma.TransactionClient,
  client: Pick<DeveloperClient, 'id' | 'ownerId' | 'environment'>,
  userId: string,
) {
  const suspension = await db.userSanction.findFirst({
    where: { userId: { in: [client.ownerId, userId] }, ...activeSanction('SUSPEND') },
    select: { id: true },
  });
  if (suspension) return false;
  return (
    client.environment === 'PROD' ||
    client.ownerId === userId ||
    (await db.developerTester.count({ where: { clientId: client.id, userId } })) > 0
  );
}

@Injectable()
export class DeveloperService implements OnModuleInit, OnModuleDestroy {
  private cleanup?: ReturnType<typeof setInterval>;

  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(LOG) private readonly log: Logger,
  ) {}

  onModuleInit() {
    this.cleanup = setInterval(() => {
      const cutoff = new Date(Date.now() - 3_600_000);
      void this.db.developerGrant
        .deleteMany({ where: { expiresAt: { lt: cutoff } } })
        .catch(() => this.log.warn('Expired developer grants could not be removed'));
      void this.db.developerToken
        .deleteMany({ where: { expiresAt: { lt: cutoff } } })
        .catch(() => this.log.warn('Expired developer tokens could not be removed'));
    }, 3_600_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.cleanup);
  }

  async list(ownerId: string) {
    const clients = await this.db.developerClient.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
      select: clientView,
    });
    const members = await this.db.developerGrant.groupBy({
      by: ['clientId', 'userId'],
      where: { clientId: { in: clients.map((client) => client.id) }, ...activeGrant() },
    });
    return clients.map((client) =>
      toClient(client, members.filter((member) => member.clientId === client.id).length),
    );
  }

  create(ownerId: string, input: DeveloperClientInput) {
    return this.db.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM "User" WHERE id = ${ownerId}::uuid FOR UPDATE`;
      if ((await db.developerClient.count({ where: { ownerId } })) >= developerClientLimit)
        throw new ConflictException('Du hast das Limit von zwölf OAuth-Apps erreicht.');
      const secret = input.type === 'CONFIDENTIAL' ? credential() : null;
      const client = await db.developerClient.create({
        data: { ...input, ownerId, secretHash: secret ? digest(secret) : null },
        select: clientView,
      });
      return { client: toClient(client), secret };
    });
  }

  update(ownerId: string, id: string, settings: DeveloperClientSettings) {
    return this.withOwnedClient(ownerId, id, async (db, client) => {
      if (
        !developerClientInput.safeParse({
          ...settings,
          environment: client.environment,
          type: client.type,
        }).success
      )
        throw new BadRequestException('Prüfe die Callback-URLs und Berechtigungen.');
      const changed =
        !sameValues(client.redirectUris, settings.redirectUris) ||
        !sameValues(client.scopes, settings.scopes);
      const renamed = client.name !== settings.name;
      if (changed) await db.developerGrant.deleteMany({ where: { clientId: id } });
      const row = await db.developerClient.update({
        where: { id },
        data: {
          ...settings,
          ...(changed || renamed ? { configurationVersion: { increment: 1 } } : {}),
        },
        select: clientView,
      });
      const members = await db.developerGrant.groupBy({
        by: ['userId'],
        where: { clientId: id, ...activeGrant() },
      });
      return toClient(row, members.length);
    });
  }

  rotate(ownerId: string, id: string) {
    return this.withOwnedClient(ownerId, id, async (db, client) => {
      if (client.type !== 'CONFIDENTIAL')
        throw new BadRequestException('Diese App verwendet kein Client-Secret.');
      const secret = credential();
      await db.developerClient.update({
        where: { id },
        data: { secretHash: digest(secret), configurationVersion: { increment: 1 } },
      });
      await db.developerGrant.deleteMany({ where: { clientId: id } });
      return { secret };
    });
  }

  remove(ownerId: string, id: string) {
    return this.withOwnedClient(ownerId, id, (db) => db.developerClient.delete({ where: { id } }));
  }

  invite(ownerId: string, id: string) {
    return this.withOwnedClient(ownerId, id, async (db, client) => {
      if (client.environment !== 'DEV')
        throw new BadRequestException('Einladungen sind für DEV-Apps verfügbar.');
      await db.developerTester.deleteMany({
        where: { clientId: id, inviteExpiresAt: { lte: new Date() } },
      });
      const testers = await db.developerTester.findMany({
        where: { clientId: id },
        select: { slot: true },
      });
      const slot = Array.from({ length: developerTesterLimit - 1 }, (_, index) => index + 1).find(
        (number) => !testers.some((tester) => tester.slot === number),
      );
      if (!slot) throw new ConflictException('Alle Testplätze sind belegt.');
      const token = credential();
      const inviteExpiresAt = new Date(Date.now() + DAY);
      await db.developerTester.create({
        data: { clientId: id, slot, inviteHash: digest(token), inviteExpiresAt },
      });
      return { token, inviteExpiresAt: inviteExpiresAt.toISOString() };
    });
  }

  removeTester(ownerId: string, id: string, slot: number) {
    return this.withOwnedClient(ownerId, id, async (db) => {
      const tester = await db.developerTester.findUnique({
        where: { clientId_slot: { clientId: id, slot } },
      });
      if (!tester) return;
      await db.developerTester.delete({ where: { clientId_slot: { clientId: id, slot } } });
      if (tester.userId)
        await db.developerGrant.deleteMany({ where: { clientId: id, userId: tester.userId } });
    });
  }

  async invitation(token: string) {
    const invite = await this.db.developerTester.findFirst({
      where: { inviteHash: digest(token), inviteExpiresAt: { gt: new Date() } },
      select: { client: { select: { name: true, owner: { select: { username: true } } } } },
    });
    if (!invite)
      throw new NotFoundException('Diese Einladung ist abgelaufen oder wurde bereits verwendet.');
    return { name: invite.client.name, owner: invite.client.owner.username };
  }

  async acceptInvite(userId: string, token: string) {
    const inviteHash = digest(token);
    const candidate = await this.db.developerTester.findUnique({
      where: { inviteHash },
      select: { clientId: true },
    });
    if (!candidate) throw new NotFoundException('Diese Einladung ist nicht mehr verfügbar.');
    await this.db.$transaction(async (db) => {
      const client = await lockClient(db, candidate.clientId);
      const invite = await db.developerTester.findUnique({ where: { inviteHash } });
      if (!client || !invite?.inviteExpiresAt || invite.inviteExpiresAt <= new Date())
        throw new NotFoundException('Diese Einladung ist nicht mehr verfügbar.');
      if (
        client.ownerId === userId ||
        (await db.developerTester.count({ where: { clientId: client.id, userId } }))
      )
        throw new ConflictException('Dieses Konto hat bereits Zugang zur DEV-App.');
      await db.developerTester.update({
        where: { inviteHash },
        data: { userId, inviteHash: null, inviteExpiresAt: null },
      });
    });
  }

  async connections(userId: string): Promise<DeveloperGrantView[]> {
    const rows = await this.db.developerGrant.findMany({
      where: { userId, ...activeGrant() },
      select: {
        scopes: true,
        createdAt: true,
        expiresAt: true,
        accessExpiresAt: true,
        client: {
          select: {
            id: true,
            name: true,
            environment: true,
            owner: { select: { username: true } },
          },
        },
      },
    });
    const connections = new Map<string, DeveloperGrantView>();
    const earliest = (a: string, b: string) => (a < b ? a : b);
    const latest = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
    for (const { client, scopes, createdAt, expiresAt, accessExpiresAt } of rows) {
      const known = connections.get(client.id);
      // Access tokens live ten minutes, so the latest expiry marks the latest token issue.
      const active = accessExpiresAt
        ? new Date(Math.min(accessExpiresAt.getTime() - ACCESS_MS, Date.now())).toISOString()
        : null;
      connections.set(client.id, {
        clientId: client.id,
        name: client.name,
        owner: client.owner.username,
        environment: client.environment,
        scopes: [...new Set([...(known?.scopes ?? []), ...developerScope.array().parse(scopes)])],
        grantedAt: known
          ? earliest(known.grantedAt, createdAt.toISOString())
          : createdAt.toISOString(),
        lastActiveAt: latest(known?.lastActiveAt ?? null, active),
        expiresAt: known
          ? latest(known.expiresAt, expiresAt.toISOString())!
          : expiresAt.toISOString(),
      });
    }
    return [...connections.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async tokens(userId: string): Promise<DeveloperTokenView[]> {
    const rows = await this.db.developerToken.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toToken);
  }

  createToken(userId: string, input: DeveloperTokenInput) {
    return this.db.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      await db.developerToken.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
      if ((await db.developerToken.count({ where: { userId } })) >= developerTokenLimit)
        throw new ConflictException('Du hast das Limit von zehn Zugriffstokens erreicht.');
      const secret = credential();
      const row = await db.developerToken.create({
        data: {
          userId,
          name: input.name,
          scopes: input.scopes,
          tokenHash: digest(secret),
          hint: secret.slice(0, 6),
          expiresAt: new Date(Date.now() + input.days * DAY),
        },
      });
      return { token: toToken(row), secret: developerTokenPrefix + secret };
    });
  }

  async revokeToken(userId: string, id: string) {
    await this.db.developerToken.deleteMany({ where: { id, userId } });
  }

  disconnect(userId: string, id: string) {
    return this.db.$transaction(async (db) => {
      const grant = await db.developerGrant.findFirst({
        where: { clientId: id, userId },
        select: { id: true },
      });
      if (!grant) return;
      await lockClient(db, id);
      await db.developerGrant.deleteMany({ where: { clientId: id, userId } });
    });
  }

  private withOwnedClient<T>(
    ownerId: string,
    id: string,
    work: (db: Prisma.TransactionClient, client: DeveloperClient) => Promise<T>,
  ) {
    return this.db.$transaction(async (db) => {
      // Check ownership before locking so one member cannot tie up another member's clients.
      const owned = await db.developerClient.findFirst({
        where: { id, ownerId },
        select: { id: true },
      });
      const client = owned && (await lockClient(db, id));
      if (!client || client.ownerId !== ownerId)
        throw new NotFoundException('OAuth-App nicht gefunden.');
      return work(db, client);
    });
  }
}

function toToken(row: {
  id: string;
  name: string;
  scopes: string[];
  hint: string;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
}): DeveloperTokenView {
  return {
    id: row.id,
    name: row.name,
    scopes: developerScope.array().parse(row.scopes),
    hint: row.hint,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

function sameValues(left: string[], right: string[]) {
  return left.length === right.length && left.every((value) => right.includes(value));
}
