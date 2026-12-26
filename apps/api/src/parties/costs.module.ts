import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  PARTY_COSTS_MAX,
  inviteCostInput,
  partyCostInput,
  partyCostUpdateInput,
  partyOwnTicketInput,
  partyPayersInput,
  partyPaymentNoteInput,
  partySettleInput,
  type PartyInviteView,
  type PartyOpenCosts,
  type WatchPartyItem,
} from '@taleshelf/contracts';
import { DB, ENV, type Environment, type PrismaClient } from '../platform.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { requestLanguage } from '../i18n.js';
import { REMIND_MS, costState, mayManage } from './cost-view.js';
import { PartiesModule, PartiesService, RUNNING_MS, type PartyRow } from './parties.module.js';

type Debtor = { debtorUserId: string } | { debtorInviteeId: string } | { debtorName: string };

/**
 * Tickets and costs of a cinema visit. The host and the guests the host picked enter what they
 * laid out per person; each payer only changes their own entries. The people concerned see their
 * share, can say it is paid, and the payer confirms.
 */
@Injectable()
export class PartyCostsService {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(PartiesService) private readonly parties: PartiesService,
  ) {}

  /** The night for someone who may enter costs. */
  private async managed(userId: string, id: string, language: string) {
    const party = await this.parties.load(id, language);
    if (!this.parties.visibleTo(party, userId))
      throw new NotFoundException('Watch-Abend nicht gefunden.');
    if (!mayManage(party, userId))
      throw new ForbiddenException('Das kann nur, wer Geld ausgelegt hat.');
    return party;
  }
  /** The columns for a person on the guest list. */
  private debtor(party: PartyRow, key: string): Debtor {
    const value = key.slice(2);
    if (key.startsWith('u:')) {
      if (party.host.username === value) return { debtorUserId: party.hostId };
      const guest = party.guests.find((row) => row.user.username === value);
      if (guest) return { debtorUserId: guest.userId };
    } else if (key.startsWith('i:')) {
      if (party.invitees.some((row) => row.id === value)) return { debtorInviteeId: value };
    } else if (party.guestNames.includes(value)) return { debtorName: value };
    throw new BadRequestException('Diese Person steht nicht auf der Gästeliste.');
  }
  /** Own entries among the ids; anything else is refused as a whole. */
  private ownCosts(party: PartyRow, payerId: string, ids: string[]) {
    const own = party.costs.filter((cost) => cost.payerId === payerId && ids.includes(cost.id));
    if (own.length !== new Set(ids).size)
      throw new NotFoundException('Diesen Eintrag gibt es nicht mehr.');
    return own;
  }

  async add(userId: string, id: string, body: unknown, language: string) {
    const parsed = partyCostInput.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Bitte gib einen Betrag und mindestens eine Person an.');
    const party = await this.managed(userId, id, language);
    if (party.kind !== 'CINEMA')
      throw new BadRequestException('Tickets und Kosten gibt es nur für Kinobesuche.');
    const { kind, label, amount, people, currency } = parsed.data;
    const debtors = people.map((key) => this.debtor(party, key));
    if (party.costs.length + debtors.length > PARTY_COSTS_MAX)
      throw new BadRequestException('Mehr Einträge passen nicht in diesen Abend.');
    const amounts = party.costs.some((cost) => cost.kind !== 'OWN');
    if (currency && amounts && currency !== party.currency)
      throw new BadRequestException('Alle Beträge eines Abends haben dieselbe Währung.');
    const now = new Date();
    await this.db.$transaction([
      ...(currency && currency !== party.currency
        ? [this.db.watchParty.update({ where: { id }, data: { currency } })]
        : []),
      this.db.watchPartyPayer.upsert({
        where: { partyId_userId: { partyId: id, userId } },
        create: { partyId: id, userId },
        update: {},
      }),
      // Whoever has a ticket now no longer gets one themselves.
      ...(kind === 'TICKET'
        ? [this.db.watchPartyCost.deleteMany({ where: { partyId: id, kind: 'OWN', OR: debtors } })]
        : []),
      this.db.watchPartyCost.createMany({
        data: debtors.map((debtor) => ({
          partyId: id,
          payerId: userId,
          kind,
          label,
          amount,
          ...debtor,
          paidAt: 'debtorUserId' in debtor && debtor.debtorUserId === userId ? now : null,
        })),
      }),
    ]);
    await this.tell(
      debtors.flatMap((debtor) => ('debtorUserId' in debtor ? [debtor.debtorUserId] : [])),
      userId,
      party,
      'COSTS',
    );
    return this.parties.get(userId, id, language);
  }
  async update(userId: string, id: string, costId: string, body: unknown, language: string) {
    const parsed = partyCostUpdateInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bitte gib einen gültigen Betrag an.');
    const party = await this.managed(userId, id, language);
    const cost = this.ownCosts(party, userId, [costId])[0]!;
    const { label, amount } = parsed.data;
    if (label === '' && cost.kind === 'EXTRA')
      throw new BadRequestException('Bitte gib an, was es war.');
    const changed = amount !== undefined && amount !== cost.amount;
    await this.db.watchPartyCost.update({
      where: { id: costId },
      data: {
        ...(label !== undefined ? { label } : {}),
        // Another amount has not been paid yet.
        ...(changed
          ? {
              amount,
              reportedAt: null,
              ...(cost.debtorUserId === userId ? {} : { paidAt: null }),
            }
          : {}),
      },
    });
    if (changed && cost.debtorUserId) await this.tell([cost.debtorUserId], userId, party, 'COSTS');
    return this.parties.get(userId, id, language);
  }
  /** Payers take back their own entries, the host any. */
  async remove(userId: string, id: string, costId: string, language: string) {
    const party = await this.managed(userId, id, language);
    const cost = party.costs.find((row) => row.id === costId && row.kind !== 'OWN');
    if (!cost) throw new NotFoundException('Diesen Eintrag gibt es nicht mehr.');
    if (cost.payerId !== userId && party.hostId !== userId)
      throw new ForbiddenException('Du kannst nur eigene Einträge löschen.');
    await this.db.watchPartyCost.deleteMany({ where: { id: costId, partyId: id } });
    return this.parties.get(userId, id, language);
  }
  /** The payer confirms own entries as paid, or opens them again. */
  async settle(userId: string, id: string, body: unknown, language: string) {
    const parsed = partySettleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const party = await this.managed(userId, id, language);
    const own = this.ownCosts(party, userId, parsed.data.costs);
    await this.db.watchPartyCost.updateMany({
      where: { partyId: id, payerId: userId, id: { in: own.map((cost) => cost.id) } },
      data: parsed.data.paid ? { paidAt: new Date() } : { paidAt: null, reportedAt: null },
    });
    return this.parties.get(userId, id, language);
  }
  /** A person says the given entries are paid (or takes that back) until the payer confirms. */
  private async reportFor(
    party: PartyRow,
    debtor: { debtorUserId: string } | { debtorInviteeId: string },
    input: { costs: string[]; paid: boolean },
    by: { actorId: string } | { name: string },
  ) {
    const mine = party.costs.filter(
      (cost) =>
        input.costs.includes(cost.id) &&
        ('debtorUserId' in debtor
          ? cost.debtorUserId === debtor.debtorUserId
          : cost.debtorInviteeId === debtor.debtorInviteeId),
    );
    if (mine.length !== new Set(input.costs).size)
      throw new NotFoundException('Diesen Eintrag gibt es nicht mehr.');
    const changed = mine.filter((cost) => costState(cost) === (input.paid ? 'OPEN' : 'REPORTED'));
    if (!changed.length) return;
    await this.db.watchPartyCost.updateMany({
      where: { id: { in: changed.map((cost) => cost.id) }, paidAt: null },
      data: { reportedAt: input.paid ? new Date() : null },
    });
    const payers = [...new Set(changed.flatMap((cost) => (cost.payerId ? [cost.payerId] : [])))];
    if (!input.paid) return;
    if ('actorId' in by) await this.tell(payers, by.actorId, party, 'PAID');
    else
      for (const payer of payers)
        await this.parties.notifyOfGuest(payer, party, 'PAID', by.name, undefined, true);
  }
  async report(userId: string, id: string, body: unknown, language: string) {
    const parsed = partySettleInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const party = await this.parties.load(id, language);
    if (!this.parties.visibleTo(party, userId))
      throw new NotFoundException('Watch-Abend nicht gefunden.');
    await this.reportFor(party, { debtorUserId: userId }, parsed.data, { actorId: userId });
    return this.parties.get(userId, id, language);
  }
  private async setOwn(party: PartyRow, debtor: Debtor, own: boolean) {
    const matches = (cost: PartyRow['costs'][number]) =>
      Object.entries(debtor).every(([key, value]) => cost[key as keyof typeof cost] === value);
    if (own && party.kind !== 'CINEMA')
      throw new BadRequestException('Tickets und Kosten gibt es nur für Kinobesuche.');
    if (own && party.costs.some((cost) => cost.kind === 'TICKET' && matches(cost)))
      throw new BadRequestException('Für diese Person gibt es schon ein Ticket.');
    await this.db.$transaction([
      this.db.watchPartyCost.deleteMany({ where: { partyId: party.id, kind: 'OWN', ...debtor } }),
      ...(own
        ? [this.db.watchPartyCost.create({ data: { partyId: party.id, kind: 'OWN', ...debtor } })]
        : []),
    ]);
  }
  async ownTicket(userId: string, id: string, body: unknown, language: string) {
    const parsed = partyOwnTicketInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const party = await this.parties.load(id, language);
    if (!this.parties.visibleTo(party, userId))
      throw new NotFoundException('Watch-Abend nicht gefunden.');
    const debtor = parsed.data.person
      ? this.debtor(party, parsed.data.person)
      : { debtorUserId: userId };
    if (!('debtorUserId' in debtor && debtor.debtorUserId === userId) && !mayManage(party, userId))
      throw new ForbiddenException('Das kann nur, wer Geld ausgelegt hat.');
    await this.setOwn(party, debtor, parsed.data.own);
    return this.parties.get(userId, id, language);
  }
  /** Host: who may enter costs. Whoever is taken off loses their entries too. */
  async payers(userId: string, id: string, body: unknown, language: string) {
    const parsed = partyPayersInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Bis zu fünf Personen können mitzahlen.');
    const party = await this.managed(userId, id, language);
    if (party.hostId !== userId)
      throw new ForbiddenException('Nur wer eingeladen hat, legt das fest.');
    const chosen = parsed.data.usernames.map((username) => {
      const guest = party.guests.find((row) => row.user.username === username);
      if (!guest) throw new BadRequestException('Auswählen kannst du nur Gäste mit Konto.');
      return guest.userId;
    });
    const before = party.payers.map((payer) => payer.userId);
    const added = chosen.filter((payer) => !before.includes(payer));
    await this.db.$transaction([
      this.db.watchPartyPayer.deleteMany({
        where: { partyId: id, userId: { notIn: [...chosen, party.hostId] } },
      }),
      this.db.watchPartyPayer.createMany({
        data: added.map((payer) => ({ partyId: id, userId: payer })),
        skipDuplicates: true,
      }),
    ]);
    await this.tell(added, userId, party, 'PAYER');
    return this.parties.get(userId, id, language);
  }
  async note(userId: string, id: string, body: unknown, language: string) {
    const parsed = partyPaymentNoteInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Der Hinweis ist zu lang.');
    await this.managed(userId, id, language);
    const { note } = parsed.data;
    await this.db.watchPartyPayer.upsert({
      where: { partyId_userId: { partyId: id, userId } },
      create: { partyId: id, userId, note },
      update: { note },
    });
    return this.parties.get(userId, id, language);
  }
  /** A payer reminds everybody with an account whose share is still open, once a day. */
  async remind(userId: string, id: string, language: string) {
    const party = await this.managed(userId, id, language);
    const open = [
      ...new Set(
        party.costs.flatMap((cost) =>
          cost.payerId === userId && cost.debtorUserId && costState(cost) === 'OPEN'
            ? [cost.debtorUserId]
            : [],
        ),
      ),
    ];
    if (!open.length) throw new BadRequestException('Von Gästen mit Konto ist nichts offen.');
    // Only one request per day gets through, also when two arrive at once.
    const { count } = await this.db.watchPartyPayer.updateMany({
      where: {
        partyId: id,
        userId,
        OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(Date.now() - REMIND_MS) } }],
      },
      data: { remindedAt: new Date() },
    });
    if (!count) throw new HttpException('Du hast heute schon erinnert.', 429);
    await this.tell(open, userId, party, 'REMIND');
    return this.parties.get(userId, id, language);
  }
  /** A new notice replaces an unread one of the same kind, so corrections do not pile up. */
  private async tell(
    userIds: string[],
    actorId: string,
    party: PartyRow,
    event: 'COSTS' | 'PAYER' | 'PAID' | 'REMIND',
  ) {
    const targets = [...new Set(userIds)].filter((id) => id !== actorId);
    if (!targets.length) return;
    await this.db.notification.deleteMany({
      where: {
        userId: { in: targets },
        actorId,
        partyId: party.id,
        partyEvent: event,
        readAt: null,
      },
    });
    await this.parties.notify(targets, actorId, party, event);
  }

  /** Nights of the last year where the viewer still owes money or gets some back. */
  async open(userId: string, language: string): Promise<PartyOpenCosts> {
    const unpaid = { paidAt: null, amount: { gt: 0 } };
    const rows = await this.db.watchPartyCost.findMany({
      where: {
        ...unpaid,
        OR: [{ payerId: userId }, { debtorUserId: userId }],
        createdAt: { gte: new Date(Date.now() - 365 * 86_400_000) },
      },
      select: { partyId: true },
      distinct: ['partyId'],
      take: 50,
    });
    const nights = await this.parties.many(
      userId,
      rows.map((row) => row.partyId),
      language,
    );
    const me = (party: WatchPartyItem) => party.costs?.people.find((person) => person.me);
    return {
      items: nights
        .map((party) => {
          const own = party.costs?.payers.find(
            (payer) => payer.user.username === me(party)?.key.slice(2),
          )?.user.username;
          const debts = (party.costs?.people ?? [])
            .filter((person) => !person.me)
            .map((person) =>
              person.items
                .filter((item) => item.payer === own && item.state !== 'PAID')
                .reduce((sum, item) => sum + item.amount, 0),
            )
            .filter((sum) => sum > 0);
          const start = party.startsAt ? new Date(party.startsAt).getTime() : null;
          return {
            partyId: party.id,
            media: { id: party.media.id, title: party.media.title },
            season: party.season,
            startsAt: party.startsAt,
            scope:
              start !== null && start < Date.now() - RUNNING_MS
                ? ('past' as const)
                : ('upcoming' as const),
            currency: party.costs?.currency ?? 'EUR',
            owe: (me(party)?.items ?? [])
              .filter((item) => item.state === 'OPEN')
              .reduce((sum, item) => sum + item.amount, 0),
            owed: debts.reduce((sum, value) => sum + value, 0),
            debtors: debts.length,
          };
        })
        .filter((item) => item.owe > 0 || item.owed > 0),
    };
  }

  /** The same for someone who answered by name, through their personal link. */
  async invite(
    token: string,
    body: unknown,
    viewerId: string | null,
    language: string,
  ): Promise<PartyInviteView> {
    const parsed = inviteCostInput.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Angaben.');
    const { party, invitee } = await this.parties.resolve(token, language);
    if (!invitee) throw new ForbiddenException('Dafür brauchst du deinen persönlichen Link.');
    const debtor = { debtorInviteeId: invitee.id };
    if ('own' in parsed.data) await this.setOwn(party, debtor, parsed.data.own);
    else await this.reportFor(party, debtor, parsed.data, { name: invitee.name });
    return this.parties.inviteView(token, viewerId, language);
  }
}

const costsBody = {
  schema: {
    type: 'object',
    required: ['costs', 'paid'],
    properties: {
      costs: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 50 },
      paid: { type: 'boolean' },
    },
  },
};

@ApiTags('Watch nights')
@ApiCookieAuth()
@Controller('parties/:id')
class PartyCostsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PartyCostsService) private readonly costs: PartyCostsService,
  ) {}
  /** Payer: a ticket or an extra for one or more people on the guest list. */
  @Post('costs')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['kind', 'amount', 'people'],
      properties: {
        kind: { type: 'string', enum: ['TICKET', 'EXTRA'] },
        label: { type: 'string', maxLength: 40 },
        amount: { type: 'integer', minimum: 0, description: 'Cents' },
        people: { type: 'array', items: { type: 'string' } },
        currency: { type: 'string' },
      },
    },
  })
  async add(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.add(userId, id, body, requestLanguage(req));
  }
  /** Payer: confirms own entries as paid, or opens them again. */
  @Post('costs/settle')
  @HttpCode(200)
  @ApiBody(costsBody)
  async settle(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.settle(userId, id, body, requestLanguage(req));
  }
  /** Guest: says the own share is paid; the payer confirms. */
  @Post('costs/report')
  @HttpCode(200)
  @ApiBody(costsBody)
  async report(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.report(userId, id, body, requestLanguage(req));
  }
  /** Payer: a notice to everybody whose share is still open, once a day. */
  @Post('costs/remind')
  @HttpCode(200)
  async remind(@Req() req: Request, @Param('id') id: string) {
    const { userId } = await this.auth.require(req);
    return this.costs.remind(userId, id, requestLanguage(req));
  }
  /** Payer: corrects an own entry. */
  @Patch('costs/:cost')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { label: { type: 'string' }, amount: { type: 'integer' } },
    },
  })
  async update(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('cost') cost: string,
    @Body() body: unknown,
  ) {
    const { userId } = await this.auth.require(req);
    return this.costs.update(userId, id, cost, body, requestLanguage(req));
  }
  @Delete('costs/:cost')
  async remove(@Req() req: Request, @Param('id') id: string, @Param('cost') cost: string) {
    const { userId } = await this.auth.require(req);
    return this.costs.remove(userId, id, cost, requestLanguage(req));
  }
  /** Gets the ticket themselves; payers may say it for others. */
  @Put('own-ticket')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['own'],
      properties: { own: { type: 'boolean' }, person: { type: 'string' } },
    },
  })
  async ownTicket(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.ownTicket(userId, id, body, requestLanguage(req));
  }
  /** Host: the guests who may enter what they laid out. */
  @Put('payers')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['usernames'],
      properties: { usernames: { type: 'array', items: { type: 'string' }, maxItems: 5 } },
    },
  })
  async payers(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.payers(userId, id, body, requestLanguage(req));
  }
  /** Payer: how to pay them back, shown to those who owe them. */
  @Put('payment-note')
  @ApiBody({ schema: { type: 'object', properties: { note: { type: 'string', maxLength: 120 } } } })
  async note(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = await this.auth.require(req);
    return this.costs.note(userId, id, body, requestLanguage(req));
  }
}

/** Open amounts over all own watch nights, for the summary above the list. */
@ApiTags('Watch nights')
@ApiCookieAuth()
@Controller('party-costs')
class OpenCostsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PartyCostsService) private readonly costs: PartyCostsService,
  ) {}
  @Get() async open(@Req() req: Request): Promise<PartyOpenCosts> {
    const { userId } = await this.auth.require(req);
    return this.costs.open(userId, requestLanguage(req));
  }
}

/** Personal invitation links: the token is the only key and opens only the own share. */
@ApiTags('Watch nights')
@Controller('invites')
class InviteCostsController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PartyCostsService) private readonly costs: PartyCostsService,
    @Inject(ENV) private readonly env: Environment,
  ) {}
  @SessionlessWrite()
  @Post(':token/costs')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        costs: { type: 'array', items: { type: 'string', format: 'uuid' } },
        paid: { type: 'boolean' },
        own: { type: 'boolean' },
      },
    },
  })
  async answer(@Req() req: Request, @Param('token') token: string, @Body() body: unknown) {
    if (req.get('origin') !== this.env.APP_ORIGIN)
      throw new ForbiddenException('Ungültige Herkunft.');
    const session = await this.auth.session(req);
    return this.costs.invite(token, body, session?.userId ?? null, requestLanguage(req));
  }
}

@Module({
  imports: [AuthModule, PartiesModule],
  controllers: [PartyCostsController, OpenCostsController, InviteCostsController],
  providers: [PartyCostsService],
})
export class PartyCostsModule {}
