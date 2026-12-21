import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  contentLocales,
  deletionInput,
  deletionVoteInput,
  faqCategoryInput,
  faqInput,
  faqOrderInput,
  type ContentLocale,
  type Faq,
  type FaqCategory,
  type StaffFaqs,
} from '@taleshelf/contracts';
import { Prisma } from '@taleshelf/database';
import { StaffDeletions } from './deletions.js';
import {
  categoryNames as categoryTranslations,
  faqSourceHash,
  parse,
  personSelect,
  SupportService,
  toPerson,
  uuid,
} from './support.service.js';

/** FAQ with its category catalogue and translations, and deletion requests for both. */
@ApiTags('Staff')
@Controller('staff')
export class StaffEditorialController {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StaffDeletions) private readonly deletions: StaffDeletions,
  ) {}

  @Get('faqs') async faqs(@Req() req: Request): Promise<StaffFaqs> {
    const actor = await this.support.staff(req, 'content');
    const db = this.support.db;
    const [categories, faqs] = await Promise.all([
      db.supportFaqCategory.findMany({
        include: { createdBy: { select: personSelect }, _count: { select: { faqs: true } } },
        orderBy: [{ position: 'asc' }, { name: 'asc' }],
      }),
      db.supportFaq.findMany({
        include: {
          category: { select: { name: true, position: true } },
          createdBy: { select: personSelect },
          translations: true,
        },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const [faqRequests, categoryRequests] = await Promise.all([
      this.deletions.pendingFor(
        actor,
        'FAQ',
        new Map(faqs.map((f) => [f.id, { creatorId: f.createdById, creator: f.createdBy }])),
      ),
      this.deletions.pendingFor(
        actor,
        'FAQ_CATEGORY',
        new Map(categories.map((c) => [c.id, { creatorId: c.createdById, creator: c.createdBy }])),
      ),
    ]);
    return {
      categories: categories.map((c): FaqCategory => ({
        id: c.id,
        name: c.name,
        translations: categoryTranslations(c.translations),
        position: c.position,
        faqCount: c._count.faqs,
        createdBy: toPerson(c.createdBy),
        deleteMode: this.deletions.mode(actor, c.createdById),
        pendingDeletion: categoryRequests.get(c.id) ?? null,
      })),
      items: faqs
        .sort((a, b) => a.category.position - b.category.position || a.position - b.position)
        .map((f): Faq => {
          const source = faqSourceHash(f.question, f.answer);
          return {
            id: f.id,
            question: f.question,
            answer: f.answer,
            categoryId: f.categoryId,
            category: f.category.name,
            position: f.position,
            published: f.published,
            translations: contentLocales.flatMap((locale) => {
              const t = f.translations.find((x) => x.locale === locale);
              return t
                ? [
                    {
                      locale,
                      question: t.question,
                      answer: t.answer,
                      outdated: t.sourceHash !== source,
                    },
                  ]
                : [];
            }),
            createdBy: toPerson(f.createdBy),
            deleteMode: this.deletions.mode(actor, f.createdById),
            pendingDeletion: faqRequests.get(f.id) ?? null,
          };
        }),
    };
  }
  private async category(tx: Prisma.TransactionClient, id: string) {
    const category = await tx.supportFaqCategory.findUnique({ where: { id } });
    if (!category) throw new NotFoundException('Die Kategorie gibt es nicht mehr.');
    return category;
  }
  /**
   * Saves the submitted translations. Unchanged texts keep the German version they were
   * written for (and stay marked as outdated once the German changes) unless confirmed.
   */
  private async saveTranslations(
    tx: Prisma.TransactionClient,
    faq: { id: string; question: string; answer: string },
    list: { locale: ContentLocale; question: string; answer: string; current?: boolean }[],
  ) {
    const existing = await tx.supportFaqTranslation.findMany({ where: { faqId: faq.id } });
    const source = faqSourceHash(faq.question, faq.answer);
    const changes = { added: [] as string[], updated: [] as string[], removed: [] as string[] };
    for (const t of list) {
      const before = existing.find((x) => x.locale === t.locale);
      const same = before && before.question === t.question && before.answer === t.answer;
      if (same && !t.current) continue;
      if (same && before.sourceHash === source) continue;
      await tx.supportFaqTranslation.upsert({
        where: { faqId_locale: { faqId: faq.id, locale: t.locale } },
        create: {
          faqId: faq.id,
          locale: t.locale,
          question: t.question,
          answer: t.answer,
          sourceHash: source,
        },
        update: { question: t.question, answer: t.answer, sourceHash: source },
      });
      (before ? changes.updated : changes.added).push(t.locale);
    }
    const removed = existing.filter((x) => !list.some((t) => t.locale === x.locale));
    if (removed.length)
      await tx.supportFaqTranslation.deleteMany({
        where: { faqId: faq.id, locale: { in: removed.map((x) => x.locale) } },
      });
    changes.removed = removed.map((x) => x.locale);
    return changes;
  }
  @Post('faqs') async createFaq(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'content');
    const { translations = [], ...input } = parse(faqInput, body);
    return this.support.db.$transaction(async (tx) => {
      const category = await this.category(tx, input.categoryId);
      // Without an explicit place a new question goes to the end of its category.
      const last = await tx.supportFaq.aggregate({
        where: { categoryId: category.id },
        _max: { position: true },
      });
      const position = input.position ?? Math.min(10000, (last._max.position ?? 0) + 10);
      const row = await tx.supportFaq.create({
        data: { ...input, position, createdById: actor.userId },
      });
      const changes = await this.saveTranslations(tx, row, translations);
      await this.support.audit(tx, actor.userId, 'faq.create', row.id, {
        question: row.question,
        category: category.name,
        published: row.published,
        translations: changes.added,
      });
      return { id: row.id };
    });
  }
  @Put('faqs/order') async orderFaqs(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'content');
    const { ids, categories } = parse(faqOrderInput, body);
    await this.support.db.$transaction(async (tx) => {
      const rows = await tx.supportFaq.findMany({
        where: { id: { in: ids } },
        select: { id: true, question: true, position: true, categoryId: true },
      });
      if (rows.length !== ids.length) throw new NotFoundException('Eine Frage gibt es nicht mehr.');
      const before = [...rows].sort((a, b) => a.position - b.position).map((r) => r.id);
      const moved = ids.filter((id, index) => before[index] !== id);
      for (const [index, id] of ids.entries())
        if (rows.find((r) => r.id === id)!.position !== (index + 1) * 10)
          await tx.supportFaq.update({ where: { id }, data: { position: (index + 1) * 10 } });
      let categoriesMoved: string[] = [];
      if (categories?.length) {
        const list = await tx.supportFaqCategory.findMany({ where: { id: { in: categories } } });
        if (list.length !== categories.length)
          throw new NotFoundException('Eine Kategorie gibt es nicht mehr.');
        const previous = [...list].sort((a, b) => a.position - b.position).map((c) => c.id);
        categoriesMoved = categories
          .filter((id, index) => previous[index] !== id)
          .map((id) => list.find((c) => c.id === id)!.name);
        for (const [index, id] of categories.entries())
          if (list.find((c) => c.id === id)!.position !== (index + 1) * 10)
            await tx.supportFaqCategory.update({
              where: { id },
              data: { position: (index + 1) * 10 },
            });
      }
      if (!moved.length && !categoriesMoved.length) return;
      await this.support.audit(tx, actor.userId, 'faq.reorder', 'faq', {
        moved: rows.filter((r) => moved.includes(r.id)).map((r) => r.question),
        categories: categoriesMoved,
        order: ids.map((id) => rows.find((r) => r.id === id)!.question),
      });
    });
    return { ok: true };
  }
  @Put('faqs/:id') async updateFaq(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'content');
    const { translations, ...input } = parse(faqInput, body);
    return this.support.db.$transaction(async (tx) => {
      const before = await tx.supportFaq.findUnique({
        where: { id: uuid(id) },
        include: { category: true },
      });
      if (!before) throw new NotFoundException('Frage nicht gefunden.');
      const category =
        input.categoryId === before.categoryId
          ? before.category
          : await this.category(tx, input.categoryId);
      // A question moved to another category goes to its end.
      const position =
        input.position ??
        (category.id === before.categoryId
          ? before.position
          : Math.min(
              10000,
              ((
                await tx.supportFaq.aggregate({
                  where: { categoryId: category.id },
                  _max: { position: true },
                })
              )._max.position ?? 0) + 10,
            ));
      const row = await tx.supportFaq.update({
        where: { id: before.id },
        data: { ...input, position },
      });
      const changes = translations
        ? await this.saveTranslations(tx, row, translations)
        : { added: [], updated: [], removed: [] };
      const changed = [
        ...(['question', 'answer', 'published'] as const).filter((key) => before[key] !== row[key]),
        ...(before.categoryId !== row.categoryId ? ['category'] : []),
        ...(changes.added.length || changes.updated.length || changes.removed.length
          ? ['translations']
          : []),
      ];
      if (changed.length)
        await this.support.audit(tx, actor.userId, 'faq.update', row.id, {
          question: row.question,
          published: row.published,
          category: category.name,
          ...(before.categoryId !== row.categoryId ? { beforeCategory: before.category.name } : {}),
          changed,
          translations: changes,
        });
      return { id: row.id };
    });
  }
  @Delete('faqs/:id') async deleteFaq(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.support.staff(req, 'content');
    return this.deletions.remove(actor, { kind: 'FAQ', targetId: uuid(id), reason: '' });
  }

  @Post('faq-categories') async createCategory(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req, 'content');
    const input = parse(faqCategoryInput, body);
    try {
      return await this.support.db.$transaction(async (tx) => {
        const last = await tx.supportFaqCategory.aggregate({ _max: { position: true } });
        const row = await tx.supportFaqCategory.create({
          data: {
            name: input.name,
            translations: input.translations,
            position: Math.min(100000, (last._max.position ?? 0) + 10),
            createdById: actor.userId,
          },
        });
        await this.support.audit(tx, actor.userId, 'faq.category.create', row.id, {
          name: row.name,
          translations: input.translations,
        });
        return { id: row.id };
      });
    } catch (failure) {
      throw this.duplicate(failure);
    }
  }
  @Put('faq-categories/:id') async updateCategory(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req, 'content');
    const input = parse(faqCategoryInput, body);
    try {
      return await this.support.db.$transaction(async (tx) => {
        const before = await this.category(tx, uuid(id));
        const previous = categoryTranslations(before.translations);
        const row = await tx.supportFaqCategory.update({
          where: { id: before.id },
          data: { name: input.name, translations: input.translations },
        });
        const languages = contentLocales.filter(
          (locale) => (previous[locale] ?? '') !== (input.translations[locale] ?? ''),
        );
        const changed = [
          ...(before.name !== row.name ? ['name'] : []),
          ...(languages.length ? ['translations'] : []),
        ];
        if (changed.length)
          await this.support.audit(tx, actor.userId, 'faq.category.update', row.id, {
            name: row.name,
            ...(before.name !== row.name ? { before: before.name } : {}),
            changed,
            languages,
          });
        return { id: row.id };
      });
    } catch (failure) {
      throw this.duplicate(failure);
    }
  }
  private duplicate(failure: unknown) {
    return failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002'
      ? new ConflictException('Diese Kategorie gibt es schon.')
      : failure;
  }
  @Delete('faq-categories/:id') async deleteCategory(@Req() req: Request, @Param('id') id: string) {
    const actor = await this.support.staff(req, 'content');
    return this.deletions.remove(actor, { kind: 'FAQ_CATEGORY', targetId: uuid(id), reason: '' });
  }

  @Get('deletions') async deletionRequests(@Req() req: Request) {
    return this.deletions.list(await this.support.staff(req));
  }
  @Post('deletions') async requestDeletion(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.support.staff(req);
    await this.support.limit(actor.userId, 'deletion-request', 60);
    return this.deletions.remove(actor, parse(deletionInput, body));
  }
  @Post('deletions/:id/vote') async voteDeletion(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.support.staff(req);
    return this.deletions.vote(actor, uuid(id), parse(deletionVoteInput, body).approve);
  }
  @Post('deletions/:id/cancel') async cancelDeletion(@Req() req: Request, @Param('id') id: string) {
    return this.deletions.cancel(await this.support.staff(req), uuid(id));
  }
}
