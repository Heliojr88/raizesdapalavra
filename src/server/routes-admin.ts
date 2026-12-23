import { Router, type Response } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { requireAdmin, requireOwner, type AuthRequest } from '../middleware/auth.ts';
import { db } from '../db/index.ts';
import {
  adminAuditLogs,
  admins,
  bibleBooks,
  categories,
  dataRequests,
  mediaAssets,
  newsletters,
  schedulerRuns,
  siteSettings,
  slugRedirects,
  studies,
  studyChapters,
  studyRevisions,
  studyTags,
  studyTemplates,
  subscribers,
  tags,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import { isSafeHttpUrl, sanitizeEditorialHtml } from '../lib/sanitize.ts';
import {
  countWordsFromHtml,
  dateToSaoPauloYmd,
  estimateReadingTimeMinutes,
  getTodaySaoPaulo,
  saoPauloLocalToUtc,
  slugify,
} from '../lib/format.ts';
import { logAdminAction } from './audit.ts';
import { deleteStoredImage, getGcsStatus, MAX_UPLOAD_BYTES, processAndStoreImage } from './storage.ts';
import {
  buildStudyEmailHtml,
  getBaseAppUrl,
  getResendStatus,
  sendTestNewsletterEmail,
  syncContactToResend,
} from './resend.ts';
import { countPendingUnsubscribeSyncs, dispatchNewsletterForStudy, enqueueResendSyncJob, runScheduledJobs } from './scheduler.ts';
import { studyToMarkdownExport, subscribersToCsv } from './export.ts';

export const adminRouter = Router();

adminRouter.use(requireAdmin);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

function parsePositiveId(raw: unknown): number | null {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(800)
  .refine((v) => !v || isSafeHttpUrl(v), { message: 'Endereço de URL inválido. Use http://, https:// ou caminho interno.' })
  .optional()
  .default('');

const hymnSchema = z.object({
  title: z.string().trim().max(200),
  artist: z.string().trim().max(160).optional().default(''),
  url: z.string().trim().max(500).refine((v) => isSafeHttpUrl(v), { message: 'Link de louvor inválido. Use http:// ou https://.' }),
  platform: z.string().trim().max(60).optional().default('Link'),
});

const studyInputSchema = z.object({
  studyNumber: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(2, 'O título é obrigatório.').max(220),
  subtitle: z.string().trim().max(300).optional().default(''),
  excerpt: z.string().trim().max(1200).optional().default(''),
  slug: z.string().trim().max(140).optional().default(''),
  authorName: z.string().trim().max(140).optional().default('Raízes na Palavra'),
  coverImageUrl: optionalSafeUrlSchema,
  coverImageAlt: z.string().trim().max(300).optional().default(''),
  ogImageUrl: optionalSafeUrlSchema,
  bookId: z.number().int().positive().nullable().optional(),
  chapters: z.array(z.number().int().min(1).max(150)).optional().default([]),
  bibleReference: z.string().trim().max(160).optional().default(''),
  readingTimeMinutes: z.number().int().min(1).max(180).optional(),
  contentHtml: z.string().optional().default(''),
  contentJson: z.string().optional().default('{}'),
  truthOfTheDay: z.string().trim().max(600).optional().default(''),
  reflectionImageUrl: optionalSafeUrlSchema,
  reflectionImageAlt: z.string().trim().max(300).optional().default(''),
  hymns: z.array(hymnSchema).optional().default([]),
  seoTitle: z.string().trim().max(180).optional().default(''),
  seoDescription: z.string().trim().max(320).optional().default(''),
  categoryId: z.number().int().positive().nullable().optional(),
  tagNames: z.array(z.string().trim().min(1).max(60)).optional().default([]),
  status: z.enum(['rascunho', 'agendado', 'publicado', 'arquivado']).optional().default('rascunho'),
  scheduledForSp: z.string().optional().nullable(), // "YYYY-MM-DDTHH:mm"
  publishDateSp: z.string().optional().default(''),
  sendNewsletterOnPublish: z.boolean().optional().default(false),
  newsletterMode: z.enum(['summary', 'full']).optional().default('summary'),
  saveRevisionNote: z.string().trim().max(140).optional(),
  triggerNewsletterNow: z.boolean().optional().default(false),
});

const BASE64_IMAGE_PATTERN = /data\s*:\s*image\//i;
function payloadHasBase64Image(data: z.infer<typeof studyInputSchema>): boolean {
  return (
    BASE64_IMAGE_PATTERN.test(data.contentHtml || '') ||
    BASE64_IMAGE_PATTERN.test(data.contentJson || '') ||
    BASE64_IMAGE_PATTERN.test(data.coverImageUrl || '') ||
    BASE64_IMAGE_PATTERN.test(data.reflectionImageUrl || '') ||
    BASE64_IMAGE_PATTERN.test(data.ogImageUrl || '')
  );
}

async function syncStudyTags(studyId: number, tagNames: string[]) {
  await db.delete(studyTags).where(eq(studyTags.studyId, studyId));
  const cleanNames = [...new Set(tagNames.map((t) => t.trim()).filter(Boolean))];
  for (const name of cleanNames) {
    const slug = slugify(name);
    if (!slug) continue;
    await db.insert(tags).values({ name, slug }).onConflictDoNothing({ target: tags.slug });
    const [row] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1);
    if (row) {
      await db.insert(studyTags).values({ studyId, tagId: row.id }).onConflictDoNothing();
    }
  }
}

async function syncStudyChapters(studyId: number, bookId: number | null | undefined, chapters: number[]) {
  await db.delete(studyChapters).where(eq(studyChapters.studyId, studyId));
  if (!bookId || chapters.length === 0) return;
  const unique = [...new Set(chapters.filter((n) => Number.isInteger(n) && n >= 1 && n <= 150))];
  for (const ch of unique) {
    await db
      .insert(studyChapters)
      .values({ studyId, bookId, chapterNumber: ch })
      .onConflictDoNothing();
  }
}

async function ensureUniqueSlug(desired: string, excludeStudyId?: number): Promise<string> {
  const base = slugify(desired) || `estudo-${Date.now()}`;
  let candidate = base;
  let suffix = 2;
  while (true) {
    const existing = await db.select({ id: studies.id }).from(studies).where(eq(studies.slug, candidate)).limit(1);
    if (!existing[0] || (excludeStudyId && existing[0].id === excludeStudyId)) {
      return candidate;
    }
    candidate = `${base}-${suffix++}`;
  }
}

// Current authenticated admin profile
adminRouter.get('/me', async (req: AuthRequest, res: Response) => {
  await ensureSeeded();
  res.json({ admin: req.adminRecord });
});

// Dashboard real metrics
adminRouter.get('/dashboard', async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      pubCount,
      draftCount,
      schedCount,
      trashCount,
      activeSubCount,
      pendingSubCount,
      newSubCount,
      viewsSum,
      topStudies,
      upcoming,
      recentNewsletters,
      recentRuns,
      openLgpd,
      pendingUnsubSyncs,
    ] = await Promise.all([
      db.select({ c: sql<number>`count(*)::int` }).from(studies).where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt))),
      db.select({ c: sql<number>`count(*)::int` }).from(studies).where(and(eq(studies.status, 'rascunho'), isNull(studies.deletedAt))),
      db.select({ c: sql<number>`count(*)::int` }).from(studies).where(and(eq(studies.status, 'agendado'), isNull(studies.deletedAt))),
      db.select({ c: sql<number>`count(*)::int` }).from(studies).where(isNotNull(studies.deletedAt)),
      db.select({ c: sql<number>`count(*)::int` }).from(subscribers).where(eq(subscribers.status, 'ativo')),
      db.select({ c: sql<number>`count(*)::int` }).from(subscribers).where(eq(subscribers.status, 'pendente')),
      db.select({ c: sql<number>`count(*)::int` }).from(subscribers).where(sql`${subscribers.createdAt} >= ${thirtyDaysAgo}`),
      db.select({ total: sql<number>`coalesce(sum(${studies.viewCount}), 0)::int` }).from(studies).where(isNull(studies.deletedAt)),
      db
        .select({ id: studies.id, title: studies.title, slug: studies.slug, bibleReference: studies.bibleReference, viewCount: studies.viewCount, isDemo: studies.isDemo })
        .from(studies)
        .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
        .orderBy(desc(studies.viewCount))
        .limit(5),
      db
        .select({ id: studies.id, title: studies.title, bibleReference: studies.bibleReference, scheduledForUtc: studies.scheduledForUtc, sendNewsletterOnPublish: studies.sendNewsletterOnPublish })
        .from(studies)
        .where(and(eq(studies.status, 'agendado'), isNull(studies.deletedAt)))
        .orderBy(asc(studies.scheduledForUtc))
        .limit(6),
      db.select().from(newsletters).orderBy(desc(newsletters.createdAt)).limit(6),
      db.select().from(schedulerRuns).orderBy(desc(schedulerRuns.startedAt)).limit(5),
      db.select({ c: sql<number>`count(*)::int` }).from(dataRequests).where(eq(dataRequests.status, 'aberta')),
      countPendingUnsubscribeSyncs(),
    ]);

    res.json({
      metrics: {
        publishedStudies: Number(pubCount[0]?.c || 0),
        draftStudies: Number(draftCount[0]?.c || 0),
        scheduledStudies: Number(schedCount[0]?.c || 0),
        trashedStudies: Number(trashCount[0]?.c || 0),
        activeSubscribers: Number(activeSubCount[0]?.c || 0),
        pendingSubscribers: Number(pendingSubCount[0]?.c || 0),
        newSubscribers30d: Number(newSubCount[0]?.c || 0),
        totalViews: Number(viewsSum[0]?.total || 0),
        openLgpdRequests: Number(openLgpd[0]?.c || 0),
        pendingUnsubscribeSyncs: pendingUnsubSyncs,
      },
      topStudies,
      upcomingScheduled: upcoming,
      recentNewsletters,
      recentSchedulerRuns: recentRuns,
      integrations: {
        gcs: getGcsStatus(),
        resend: getResendStatus(),
        schedulerConfigured: Boolean(process.env['SCHEDULER_SECRET']?.trim()),
      },
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    res.status(500).json({ error: 'Erro ao carregar o dashboard.' });
  }
});

// List studies (supports status filter and trash=true)
adminRouter.get('/studies', async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const trash = req.query.trash === 'true';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const conditions = [trash ? isNotNull(studies.deletedAt) : isNull(studies.deletedAt)];
    if (!trash && ['rascunho', 'agendado', 'publicado', 'arquivado'].includes(status)) {
      conditions.push(eq(studies.status, status));
    }

    const rows = await db
      .select()
      .from(studies)
      .where(and(...conditions))
      .orderBy(desc(studies.updatedAt));

    const ids = rows.map((r) => r.id);
    const [chaps, tagLinks, books, nlRows] = await Promise.all([
      ids.length ? db.select().from(studyChapters).where(inArray(studyChapters.studyId, ids)) : Promise.resolve([]),
      ids.length
        ? db
            .select({ studyId: studyTags.studyId, name: tags.name })
            .from(studyTags)
            .innerJoin(tags, eq(studyTags.tagId, tags.id))
            .where(inArray(studyTags.studyId, ids))
        : Promise.resolve([]),
      db.select().from(bibleBooks).orderBy(asc(bibleBooks.orderIndex)),
      ids.length
        ? db.select({ studyId: newsletters.studyId, status: newsletters.status, sentAt: newsletters.sentAt }).from(newsletters).where(and(inArray(newsletters.studyId, ids), eq(newsletters.isTest, false)))
        : Promise.resolve([]),
    ]);

    const bookMap = new Map(books.map((b) => [b.id, b]));
    const items = rows.map((r) => ({
      ...r,
      book: r.bookId ? bookMap.get(r.bookId) ?? null : null,
      chapters: chaps.filter((c) => c.studyId === r.id).map((c) => c.chapterNumber).sort((a, b) => a - b),
      tagNames: tagLinks.filter((t) => t.studyId === r.id).map((t) => t.name),
      newsletterStatus: nlRows.find((n) => n.studyId === r.id)?.status ?? null,
    }));

    res.json({ items });
  } catch (err) {
    console.error('Admin studies list error:', err);
    res.status(500).json({ error: 'Erro ao listar estudos.' });
  }
});

adminRouter.get('/studies/:id', async (req: AuthRequest, res: Response) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }

  try {
    const [study] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
    if (!study) {
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }

    const [chaps, tagLinks, nlRows] = await Promise.all([
      db.select().from(studyChapters).where(eq(studyChapters.studyId, id)),
      db.select({ name: tags.name }).from(studyTags).innerJoin(tags, eq(studyTags.tagId, tags.id)).where(eq(studyTags.studyId, id)),
      db.select().from(newsletters).where(and(eq(newsletters.studyId, id), eq(newsletters.isTest, false))).limit(1),
    ]);

    res.json({
      study: {
        ...study,
        chapters: chaps.map((c) => c.chapterNumber).sort((a, b) => a - b),
        tagNames: tagLinks.map((t) => t.name),
        hymns: (() => {
          try {
            return JSON.parse(study.hymnsJson || '[]');
          } catch {
            return [];
          }
        })(),
        newsletter: nlRows[0] ?? null,
      },
    });
  } catch (err) {
    console.error('Admin get study error:', err);
    res.status(500).json({ error: 'Erro ao carregar estudo.' });
  }
});

adminRouter.post('/studies', async (req: AuthRequest, res: Response) => {
  const parsed = studyInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    return;
  }

  const data = parsed.data;
  if (payloadHasBase64Image(data)) {
    res.status(400).json({
      error: 'Imagens em Base64 (data:image/...) não são permitidas. Aguarde o envio automático para o armazenamento antes de salvar.',
    });
    return;
  }
  if ((data.triggerNewsletterNow || data.sendNewsletterOnPublish) && req.adminRecord!.role !== 'owner') {
    res.status(403).json({ error: 'Apenas o proprietário (owner) pode disparar ou agendar o envio de newsletters.' });
    return;
  }
  const cleanHtml = sanitizeEditorialHtml(data.contentHtml);
  const words = countWordsFromHtml(cleanHtml);
  const readingTime = data.readingTimeMinutes || estimateReadingTimeMinutes(words);
  const uniqueSlug = await ensureUniqueSlug(data.slug || `${data.bibleReference} ${data.title}`);
  const scheduledUtc = data.status === 'agendado' && data.scheduledForSp ? saoPauloLocalToUtc(data.scheduledForSp) : null;
  if (data.status === 'agendado' && !scheduledUtc) {
    res.status(400).json({ error: 'Informe data e hora válidas (fuso de Brasília) para agendar a publicação.' });
    return;
  }
  const publishDateSp =
    data.publishDateSp && /^\d{4}-\d{2}-\d{2}$/.test(data.publishDateSp)
      ? data.publishDateSp
      : scheduledUtc
        ? dateToSaoPauloYmd(scheduledUtc)
        : getTodaySaoPaulo();

  try {
    const [inserted] = await db
      .insert(studies)
      .values({
        studyNumber: data.studyNumber ?? null,
        title: data.title,
        subtitle: data.subtitle,
        excerpt: data.excerpt,
        slug: uniqueSlug,
        authorName: data.authorName || req.adminRecord?.name || 'Raízes na Palavra',
        coverImageUrl: data.coverImageUrl,
        coverImageAlt: data.coverImageAlt,
        ogImageUrl: data.ogImageUrl || data.coverImageUrl,
        bookId: data.bookId ?? null,
        bibleReference: data.bibleReference,
        readingTimeMinutes: readingTime,
        wordCount: words,
        contentHtml: cleanHtml,
        contentJson: data.contentJson,
        truthOfTheDay: data.truthOfTheDay,
        reflectionImageUrl: data.reflectionImageUrl,
        reflectionImageAlt: data.reflectionImageAlt,
        hymnsJson: JSON.stringify(data.hymns),
        seoTitle: data.seoTitle,
        seoDescription: data.seoDescription,
        categoryId: data.categoryId ?? null,
        status: data.status,
        isDemo: false,
        scheduledForUtc: scheduledUtc,
        publishedAtUtc: data.status === 'publicado' ? new Date() : null,
        publishDateSp,
        sendNewsletterOnPublish: data.sendNewsletterOnPublish,
        newsletterMode: data.newsletterMode,
        createdByAdminId: req.adminRecord?.id ?? null,
        updatedByAdminId: req.adminRecord?.id ?? null,
      })
      .returning();

    await Promise.all([
      syncStudyChapters(inserted.id, data.bookId, data.chapters),
      syncStudyTags(inserted.id, data.tagNames),
      db.insert(studyRevisions).values({
        studyId: inserted.id,
        title: inserted.title,
        subtitle: inserted.subtitle,
        excerpt: inserted.excerpt,
        contentHtml: inserted.contentHtml,
        contentJson: inserted.contentJson,
        truthOfTheDay: inserted.truthOfTheDay,
        note: data.saveRevisionNote || 'Versão inicial criada',
        savedByEmail: req.adminRecord!.email,
      }),
    ]);

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'study.create',
      entityType: 'study',
      entityId: inserted.id,
      details: { title: inserted.title, status: inserted.status, slug: inserted.slug },
    });

    let newsletterResult = null;
    if (data.status === 'publicado' && data.triggerNewsletterNow) {
      const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
      newsletterResult = await dispatchNewsletterForStudy(inserted.id, {
        mode: data.newsletterMode,
        createdByEmail: req.adminRecord!.email,
        appUrl,
      });
      await logAdminAction({
        adminId: req.adminRecord!.id,
        adminEmail: req.adminRecord!.email,
        action: 'newsletter.send_on_publish',
        entityType: 'newsletter',
        entityId: newsletterResult.newsletterId,
        details: { studyId: inserted.id, ok: newsletterResult.ok, blockedPendingUnsubscribe: newsletterResult.blockedPendingUnsubscribe },
      });
    }

    res.status(201).json({ study: inserted, newsletterResult });
  } catch (err) {
    console.error('Create study error:', err);
    res.status(500).json({ error: 'Não foi possível criar o estudo.' });
  }
});

adminRouter.put('/studies/:id', async (req: AuthRequest, res: Response) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }

  const parsed = studyInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    return;
  }

  try {
    const [existing] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }

    const data = parsed.data;
    if (payloadHasBase64Image(data)) {
      res.status(400).json({
        error: 'Imagens em Base64 (data:image/...) não são permitidas. Aguarde o envio automático para o armazenamento antes de salvar.',
      });
      return;
    }
    const enablingNewsletter =
      (data.triggerNewsletterNow && existing.status !== 'publicado') ||
      (data.sendNewsletterOnPublish && !existing.sendNewsletterOnPublish);
    if (enablingNewsletter && req.adminRecord!.role !== 'owner') {
      res.status(403).json({ error: 'Apenas o proprietário (owner) pode disparar ou agendar o envio de newsletters.' });
      return;
    }
    const cleanHtml = sanitizeEditorialHtml(data.contentHtml);
    const words = countWordsFromHtml(cleanHtml);
    const readingTime = data.readingTimeMinutes || estimateReadingTimeMinutes(words);
    const uniqueSlug = await ensureUniqueSlug(data.slug || existing.slug, existing.id);
    let scheduledUtc = existing.scheduledForUtc;
    if (data.status === 'agendado') {
      if (data.scheduledForSp) {
        const parsedSchedule = saoPauloLocalToUtc(data.scheduledForSp);
        if (!parsedSchedule) {
          res.status(400).json({ error: 'Data ou hora de agendamento inválida. Use o fuso de Brasília.' });
          return;
        }
        scheduledUtc = parsedSchedule;
      } else if (!scheduledUtc) {
        res.status(400).json({ error: 'Informe data e hora válidas (fuso de Brasília) para agendar a publicação.' });
        return;
      }
    }
    const publishDateSp =
      data.publishDateSp && /^\d{4}-\d{2}-\d{2}$/.test(data.publishDateSp)
        ? data.publishDateSp
        : scheduledUtc
          ? dateToSaoPauloYmd(scheduledUtc)
          : existing.publishDateSp || getTodaySaoPaulo();

    const wasPublished = existing.status === 'publicado';
    const becomingPublished = data.status === 'publicado' && !wasPublished;

    // Record automatic 301 redirect if slug of a published study changed
    if (existing.slug !== uniqueSlug && wasPublished) {
      await db
        .insert(slugRedirects)
        .values({ oldSlug: existing.slug, newSlug: uniqueSlug, studyId: existing.id })
        .onConflictDoUpdate({
          target: slugRedirects.oldSlug,
          set: { newSlug: uniqueSlug, studyId: existing.id },
        });
    }

    const [updated] = await db
      .update(studies)
      .set({
        studyNumber: data.studyNumber ?? null,
        title: data.title,
        subtitle: data.subtitle,
        excerpt: data.excerpt,
        slug: uniqueSlug,
        authorName: data.authorName || existing.authorName,
        coverImageUrl: data.coverImageUrl,
        coverImageAlt: data.coverImageAlt,
        ogImageUrl: data.ogImageUrl || data.coverImageUrl,
        bookId: data.bookId ?? null,
        bibleReference: data.bibleReference,
        readingTimeMinutes: readingTime,
        wordCount: words,
        contentHtml: cleanHtml,
        contentJson: data.contentJson,
        truthOfTheDay: data.truthOfTheDay,
        reflectionImageUrl: data.reflectionImageUrl,
        reflectionImageAlt: data.reflectionImageAlt,
        hymnsJson: JSON.stringify(data.hymns),
        seoTitle: data.seoTitle,
        seoDescription: data.seoDescription,
        categoryId: data.categoryId ?? null,
        status: data.status,
        scheduledForUtc: data.status === 'agendado' ? scheduledUtc : null,
        publishedAtUtc: becomingPublished ? new Date() : existing.publishedAtUtc,
        publishDateSp,
        sendNewsletterOnPublish: data.sendNewsletterOnPublish,
        newsletterMode: data.newsletterMode,
        updatedByAdminId: req.adminRecord?.id ?? null,
        updatedAt: new Date(),
      })
      .where(eq(studies.id, id))
      .returning();

    await Promise.all([
      syncStudyChapters(updated.id, data.bookId, data.chapters),
      syncStudyTags(updated.id, data.tagNames),
      db.insert(studyRevisions).values({
        studyId: updated.id,
        title: updated.title,
        subtitle: updated.subtitle,
        excerpt: updated.excerpt,
        contentHtml: updated.contentHtml,
        contentJson: updated.contentJson,
        truthOfTheDay: updated.truthOfTheDay,
        note: data.saveRevisionNote || 'Edição salva',
        savedByEmail: req.adminRecord!.email,
      }),
    ]);

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: existing.slug !== uniqueSlug ? 'study.update_slug_redirect' : 'study.update',
      entityType: 'study',
      entityId: updated.id,
      details: { title: updated.title, status: updated.status, oldSlug: existing.slug, newSlug: uniqueSlug },
    });

    // CRITICAL: NEVER auto-send newsletter when editing an already-published article!
    let newsletterResult = null;
    if (data.status === 'publicado' && data.triggerNewsletterNow && !wasPublished) {
      const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
      newsletterResult = await dispatchNewsletterForStudy(updated.id, {
        mode: data.newsletterMode,
        createdByEmail: req.adminRecord!.email,
        appUrl,
      });
      await logAdminAction({
        adminId: req.adminRecord!.id,
        adminEmail: req.adminRecord!.email,
        action: 'newsletter.send_on_publish',
        entityType: 'newsletter',
        entityId: newsletterResult.newsletterId,
        details: { studyId: updated.id, ok: newsletterResult.ok, blockedPendingUnsubscribe: newsletterResult.blockedPendingUnsubscribe },
      });
    }

    res.json({ study: updated, newsletterResult });
  } catch (err) {
    console.error('Update study error:', err);
    res.status(500).json({ error: 'Não foi possível atualizar o estudo.' });
  }
});

// Duplicate article
adminRouter.post('/studies/:id/duplicate', async (req: AuthRequest, res: Response) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }

  try {
    const [source] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
    if (!source) {
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }

    const newSlug = await ensureUniqueSlug(`${source.slug}-copia`);
    const [copy] = await db
      .insert(studies)
      .values({
        ...source,
        id: undefined,
        title: `${source.title} (Cópia)`,
        slug: newSlug,
        status: 'rascunho',
        isDemo: false,
        viewCount: 0,
        scheduledForUtc: null,
        publishedAtUtc: null,
        sendNewsletterOnPublish: false,
        deletedAt: null,
        createdByAdminId: req.adminRecord?.id ?? null,
        updatedByAdminId: req.adminRecord?.id ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    const [srcChaps, srcTags] = await Promise.all([
      db.select().from(studyChapters).where(eq(studyChapters.studyId, source.id)),
      db.select({ tagId: studyTags.tagId }).from(studyTags).where(eq(studyTags.studyId, source.id)),
    ]);

    for (const c of srcChaps) {
      await db.insert(studyChapters).values({ studyId: copy.id, bookId: c.bookId, chapterNumber: c.chapterNumber }).onConflictDoNothing();
    }
    for (const t of srcTags) {
      await db.insert(studyTags).values({ studyId: copy.id, tagId: t.tagId }).onConflictDoNothing();
    }

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'study.duplicate',
      entityType: 'study',
      entityId: copy.id,
      details: { sourceId: source.id, title: copy.title },
    });

    res.status(201).json({ study: copy });
  } catch (err) {
    console.error('Duplicate study error:', err);
    res.status(500).json({ error: 'Erro ao duplicar estudo.' });
  }
});

// Soft delete (move to trash)
adminRouter.delete('/studies/:id', async (req: AuthRequest, res: Response) => {
  const id = parseInt(String(req.params.id), 10);
  const permanent = req.query.permanent === 'true';
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }

  try {
    const [existing] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }

    if (permanent) {
      if (req.adminRecord!.role !== 'owner') {
        res.status(403).json({ error: 'A exclusão definitiva de estudos é restrita ao proprietário (owner).' });
        return;
      }
      await db.delete(studies).where(eq(studies.id, id));
      await logAdminAction({
        adminId: req.adminRecord!.id,
        adminEmail: req.adminRecord!.email,
        action: 'study.delete_permanent',
        entityType: 'study',
        entityId: id,
        details: { title: existing.title, isDemo: existing.isDemo },
      });
      res.json({ ok: true, permanent: true });
      return;
    }

    await db.update(studies).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(studies.id, id));
    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'study.trash',
      entityType: 'study',
      entityId: id,
      details: { title: existing.title },
    });
    res.json({ ok: true, permanent: false });
  } catch (err) {
    console.error('Delete study error:', err);
    res.status(500).json({ error: 'Erro ao excluir estudo.' });
  }
});

// Restore from trash
adminRouter.post('/studies/:id/restore', async (req: AuthRequest, res: Response) => {
  const id = parseInt(String(req.params.id), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  try {
    await db.update(studies).set({ deletedAt: null, updatedAt: new Date() }).where(eq(studies.id, id));
    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'study.restore',
      entityType: 'study',
      entityId: id,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Restore study error:', err);
    res.status(500).json({ error: 'Erro ao restaurar estudo.' });
  }
});

// Revisions
adminRouter.get('/studies/:id/revisions', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const rows = await db
    .select()
    .from(studyRevisions)
    .where(eq(studyRevisions.studyId, id))
    .orderBy(desc(studyRevisions.createdAt))
    .limit(30);
  res.json({ revisions: rows });
});

adminRouter.post('/studies/:id/revisions/:revId/restore', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  const revId = parsePositiveId(req.params.revId);
  if (!id || !revId) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  try {
    const [rev] = await db
      .select()
      .from(studyRevisions)
      .where(and(eq(studyRevisions.id, revId), eq(studyRevisions.studyId, id)))
      .limit(1);
    if (!rev) {
      res.status(404).json({ error: 'Revisão não encontrada.' });
      return;
    }

    const [updated] = await db
      .update(studies)
      .set({
        title: rev.title,
        subtitle: rev.subtitle,
        excerpt: rev.excerpt,
        contentHtml: rev.contentHtml,
        contentJson: rev.contentJson,
        truthOfTheDay: rev.truthOfTheDay,
        wordCount: countWordsFromHtml(rev.contentHtml),
        readingTimeMinutes: estimateReadingTimeMinutes(countWordsFromHtml(rev.contentHtml)),
        updatedAt: new Date(),
      })
      .where(eq(studies.id, id))
      .returning();

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'study.restore_revision',
      entityType: 'study',
      entityId: id,
      details: { revisionId: revId },
    });
    res.json({ study: updated });
  } catch (err) {
    console.error('Restore revision error:', err);
    res.status(500).json({ error: 'Erro ao restaurar revisão.' });
  }
});

// Export individual study (Markdown / JSON — export-only for backup & portability!)
adminRouter.get('/studies/:id/export/md', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [study] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
  if (!study) {
    res.status(404).json({ error: 'Estudo não encontrado.' });
    return;
  }
  const tagLinks = await db
    .select({ name: tags.name })
    .from(studyTags)
    .innerJoin(tags, eq(studyTags.tagId, tags.id))
    .where(eq(studyTags.studyId, id));

  const md = studyToMarkdownExport({ ...study, tags: tagLinks.map((t) => t.name) });
  const safeName = slugify(study.slug) || `estudo-${study.id}`;
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.md"`);
  res.send(md);
});

adminRouter.get('/studies/:id/export/json', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [study] = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
  if (!study) {
    res.status(404).json({ error: 'Estudo não encontrado.' });
    return;
  }
  const [chaps, tagLinks] = await Promise.all([
    db.select().from(studyChapters).where(eq(studyChapters.studyId, id)),
    db.select({ name: tags.name }).from(studyTags).innerJoin(tags, eq(studyTags.tagId, tags.id)).where(eq(studyTags.studyId, id)),
  ]);

  const safeName = slugify(study.slug) || `estudo-${study.id}`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.json"`);
  res.send(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        study: {
          ...study,
          chapters: chaps.map((c) => c.chapterNumber),
          tags: tagLinks.map((t) => t.name),
          hymns: JSON.parse(study.hymnsJson || '[]'),
        },
      },
      null,
      2,
    ),
  );
});

// Full archive export (owner-only)
adminRouter.get('/export/archive.json', requireOwner, async (req: AuthRequest, res: Response) => {
  try {
    const [allStudies, allChaps, allTags, allStudyTags, allCats, allTemplates, allMedia, allSettings] = await Promise.all([
      db.select().from(studies).orderBy(asc(studies.id)),
      db.select().from(studyChapters),
      db.select().from(tags),
      db.select().from(studyTags),
      db.select().from(categories),
      db.select().from(studyTemplates),
      db.select().from(mediaAssets),
      db.select().from(siteSettings),
    ]);

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'archive.export',
      entityType: 'archive',
      details: { studiesCount: allStudies.length },
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="raizes-na-palavra-acervo-${getTodaySaoPaulo()}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          version: '1.0',
          studies: allStudies,
          studyChapters: allChaps,
          tags: allTags,
          studyTags: allStudyTags,
          categories: allCats,
          templates: allTemplates,
          mediaAssets: allMedia,
          siteSettings: allSettings,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error('Archive export error:', err);
    res.status(500).json({ error: 'Erro ao exportar acervo.' });
  }
});

// Optional Editorial Templates (start blank or from saved template)
adminRouter.get('/templates', async (_req: AuthRequest, res: Response) => {
  await ensureSeeded();
  const rows = await db.select().from(studyTemplates).orderBy(desc(studyTemplates.isDefault), asc(studyTemplates.name));
  res.json({ templates: rows });
});

adminRouter.post('/templates', async (req: AuthRequest, res: Response) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(300).optional().default(''),
    contentHtml: z.string().min(1),
    contentJson: z.string().optional().default('{}'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Informe um nome e conteúdo para o modelo.' });
    return;
  }
  const [inserted] = await db
    .insert(studyTemplates)
    .values({
      name: parsed.data.name,
      description: parsed.data.description,
      contentHtml: sanitizeEditorialHtml(parsed.data.contentHtml),
      contentJson: parsed.data.contentJson,
      isDefault: false,
      createdByEmail: req.adminRecord!.email,
    })
    .returning();

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'template.create',
    entityType: 'template',
    entityId: inserted.id,
    details: { name: inserted.name },
  });
  res.status(201).json({ template: inserted });
});

adminRouter.delete('/templates/:id', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [deleted] = await db.delete(studyTemplates).where(eq(studyTemplates.id, id)).returning();
  if (deleted) {
    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'template.delete',
      entityType: 'template',
      entityId: id,
      details: { name: deleted.name },
    });
  }
  res.json({ ok: true });
});

// Categories
adminRouter.get('/categories', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(categories).orderBy(asc(categories.name));
  res.json({ categories: rows });
});

adminRouter.post('/categories', async (req: AuthRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Nome da categoria obrigatório.' });
    return;
  }
  const slug = slugify(name);
  const [cat] = await db
    .insert(categories)
    .values({ name, slug, description: String(req.body?.description || '') })
    .onConflictDoNothing({ target: categories.slug })
    .returning();
  if (cat) {
    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'category.create',
      entityType: 'category',
      entityId: cat.id,
      details: { name: cat.name, slug: cat.slug },
    });
  }
  res.status(201).json({ category: cat });
});

// Media library (direct device upload -> WebP -> GCS or explicit local-preview)
adminRouter.get('/media', async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(mediaAssets).orderBy(desc(mediaAssets.createdAt));
  res.json({
    items: rows.map((r) => ({
      ...r,
      responsiveUrls: (() => {
        try {
          return JSON.parse(r.responsiveUrlsJson || '{}');
        } catch {
          return {};
        }
      })(),
    })),
    storageStatus: getGcsStatus(),
  });
});

adminRouter.post(
  '/media/upload',
  (req: AuthRequest, res: Response, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(400).json({ error: 'A imagem excede o limite máximo de 10 MB.' });
            return;
          }
          res.status(400).json({ error: `Falha no envio do arquivo: ${err.message}` });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Arquivo inválido.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem para enviar.' });
      return;
    }

    const folder = typeof req.body?.folder === 'string' ? req.body.folder : 'artigos';
    const altText = typeof req.body?.altText === 'string' ? req.body.altText.trim().slice(0, 300) : '';
    const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 400) : '';

    const stored = await processAndStoreImage(req.file.buffer, req.file.mimetype, folder);

    const [asset] = await db
      .insert(mediaAssets)
      .values({
        storageProvider: stored.storageProvider,
        storageKey: stored.storageKey,
        url: stored.url,
        responsiveUrlsJson: JSON.stringify(stored.responsiveUrls),
        filename: req.file.originalname.slice(0, 180),
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        width: stored.width,
        height: stored.height,
        folder: folder === 'capas' || folder === 'reflexoes' || folder === 'galerias' || folder === 'posts' ? folder : 'artigos',
        altText,
        caption,
        uploadedByEmail: req.adminRecord!.email,
      })
      .returning();

    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'media.upload',
      entityType: 'media',
      entityId: asset.id,
      details: { filename: asset.filename, provider: asset.storageProvider, sizeBytes: asset.sizeBytes },
    });

    res.status(201).json({
      asset: { ...asset, responsiveUrls: stored.responsiveUrls },
      pendingGcs: stored.storageProvider !== 'gcs',
    });
  } catch (err) {
    const errCode =
      typeof (err as { code?: unknown })?.code === 'number' || typeof (err as { code?: unknown })?.code === 'string'
        ? String((err as { code?: unknown }).code)
        : '';
    console.error('Media upload error:', {
      folder: req.body?.folder,
      filename: req.file?.originalname,
      mimetype: req.file?.mimetype,
      size: req.file?.size,
      code: errCode || undefined,
      err,
    });
    const rawMsg = err instanceof Error ? err.message : 'Erro ao processar imagem.';
    if (rawMsg.includes('Armazenamento permanente não configurado')) {
      res.status(503).json({ error: rawMsg });
      return;
    }
    const isGcsError =
      Boolean(errCode) &&
      (errCode === '403' ||
        errCode === '404' ||
        errCode === '401' ||
        errCode === 'EACCES' ||
        errCode === 'ENOTFOUND' ||
        errCode === 'ETIMEDOUT' ||
        rawMsg.toLowerCase().includes('storage') ||
        rawMsg.toLowerCase().includes('bucket') ||
        rawMsg.toLowerCase().includes('permission') ||
        rawMsg.toLowerCase().includes('caller does not have'));
    if (isGcsError) {
      res.status(502).json({
        error: `Falha no Google Cloud Storage (${errCode}): ${rawMsg}`,
      });
      return;
    }
    res.status(400).json({ error: rawMsg });
  }
});

adminRouter.patch('/media/:id', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const altText = typeof req.body?.altText === 'string' ? req.body.altText.trim().slice(0, 300) : undefined;
  const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 400) : undefined;
  const folder = typeof req.body?.folder === 'string' ? req.body.folder : undefined;
  const [updated] = await db
    .update(mediaAssets)
    .set({
      ...(altText !== undefined ? { altText } : {}),
      ...(caption !== undefined ? { caption } : {}),
      ...(folder && ['capas', 'reflexoes', 'artigos', 'galerias', 'posts'].includes(folder) ? { folder } : {}),
    })
    .where(eq(mediaAssets.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Arquivo não encontrado.' });
    return;
  }
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'media.update',
    entityType: 'media',
    entityId: id,
    details: { folder: updated.folder, hasAltText: Boolean(updated.altText) },
  });
  res.json({ asset: updated });
});

adminRouter.delete('/media/:id', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [existing] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
  if (!existing) {
    res.status(404).json({ error: 'Arquivo não encontrado.' });
    return;
  }
  await deleteStoredImage(existing.storageProvider, existing.storageKey, existing.responsiveUrlsJson);
  await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'media.delete',
    entityType: 'media',
    entityId: id,
    details: { filename: existing.filename },
  });
  res.json({ ok: true });
});

// Subscribers & CSV Export
adminRouter.get('/subscribers', async (req: AuthRequest, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const where = ['pendente', 'ativo', 'descadastrado', 'suprimido'].includes(status)
    ? eq(subscribers.status, status)
    : undefined;
  const rows = await db
    .select({
      id: subscribers.id,
      email: subscribers.email,
      firstName: subscribers.firstName,
      status: subscribers.status,
      resendSyncPending: subscribers.resendSyncPending,
      suppressedReason: subscribers.suppressedReason,
      confirmedAt: subscribers.confirmedAt,
      unsubscribedAt: subscribers.unsubscribedAt,
      createdAt: subscribers.createdAt,
    })
    .from(subscribers)
    .where(where)
    .orderBy(desc(subscribers.createdAt));
  res.json({ items: rows });
});

adminRouter.get('/subscribers/export.csv', requireOwner, async (req: AuthRequest, res: Response) => {
  const rows = await db.select().from(subscribers).orderBy(desc(subscribers.createdAt));
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'subscribers.export_csv',
    entityType: 'subscriber',
    details: { count: rows.length },
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="assinantes-raizes-${getTodaySaoPaulo()}.csv"`);
  res.send(subscribersToCsv(rows));
});

adminRouter.post('/subscribers/:id/unsubscribe', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [sub] = await db.select().from(subscribers).where(eq(subscribers.id, id)).limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Assinante não encontrado.' });
    return;
  }
  const syncRes = await syncContactToResend(sub.email, sub.firstName, true);
  const syncPending = !syncRes.pendingConfig && Boolean(syncRes.error);
  if (syncPending) {
    await enqueueResendSyncJob({
      subscriberId: sub.id,
      email: sub.email,
      firstName: sub.firstName,
      operation: 'unsubscribe',
      lastError: syncRes.error,
    });
  }
  await db
    .update(subscribers)
    .set({
      status: 'descadastrado',
      resendSyncPending: syncPending,
      unsubscribedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(subscribers.id, id));
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'subscriber.unsubscribe',
    entityType: 'subscriber',
    entityId: id,
    details: { resendSyncPending: syncPending },
  });
  res.json({ ok: true, resendSyncPending: syncPending });
});

adminRouter.delete('/subscribers/:id', requireOwner, async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const [sub] = await db.select().from(subscribers).where(eq(subscribers.id, id)).limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Assinante não encontrado.' });
    return;
  }
  // Always unsubscribe/suppress the contact in Resend before removing locally (LGPD erasure)
  const syncRes = await syncContactToResend(sub.email, sub.firstName, true);
  if (!syncRes.pendingConfig && syncRes.error) {
    await enqueueResendSyncJob({
      subscriberId: sub.id,
      email: sub.email,
      firstName: sub.firstName,
      operation: 'unsubscribe',
      lastError: syncRes.error,
    });
    res.status(502).json({
      error: 'Não foi possível descadastrar o contato no Resend agora. O cancelamento foi enfileirado e os disparos foram pausados até a sincronização.',
    });
    return;
  }
  await db.delete(subscribers).where(eq(subscribers.id, id));
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'subscriber.delete_lgpd',
    entityType: 'subscriber',
    entityId: id,
    details: { resendSynced: !syncRes.pendingConfig },
  });
  res.json({ ok: true });
});

// Newsletters
adminRouter.get('/newsletters', async (_req: AuthRequest, res: Response) => {
  const [items, pubStudies, pendingUnsubSyncCount] = await Promise.all([
    db.select().from(newsletters).orderBy(desc(newsletters.createdAt)).limit(50),
    db
      .select({ id: studies.id, title: studies.title, bibleReference: studies.bibleReference, publishDateSp: studies.publishDateSp, slug: studies.slug, isDemo: studies.isDemo })
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt), eq(studies.isDemo, false)))
      .orderBy(desc(studies.publishDateSp)),
    countPendingUnsubscribeSyncs(),
  ]);
  res.json({ items, eligibleStudies: pubStudies, resendStatus: getResendStatus(), pendingUnsubSyncCount });
});

adminRouter.post('/newsletters/preview', async (req: AuthRequest, res: Response) => {
  const studyId = parseInt(String(req.body?.studyId || '0'), 10);
  const mode = req.body?.mode === 'full' ? 'full' : 'summary';
  const [study] = await db.select().from(studies).where(eq(studies.id, studyId)).limit(1);
  if (!study) {
    res.status(404).json({ error: 'Estudo não encontrado.' });
    return;
  }
  const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
  const html = buildStudyEmailHtml({
    title: study.title,
    bibleReference: study.bibleReference,
    publishDateSp: study.publishDateSp || getTodaySaoPaulo(),
    slug: study.slug,
    coverImageUrl: study.coverImageUrl,
    excerpt: study.excerpt,
    contentHtml: study.contentHtml,
    truthOfTheDay: study.truthOfTheDay,
    mode,
    unsubscribeUrl: `${appUrl}/newsletter/cancelar?token=exemplo`,
    appUrl,
  });
  const defaultSubject = `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`;
  res.json({ html, defaultSubject });
});

adminRouter.post('/newsletters/test', requireOwner, async (req: AuthRequest, res: Response) => {
  const toEmail = typeof req.body?.toEmail === 'string' ? req.body.toEmail.trim() : '';
  const studyId = parseInt(String(req.body?.studyId || '0'), 10);
  const mode = req.body?.mode === 'full' ? 'full' : 'summary';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';

  if (!toEmail || !z.string().email().safeParse(toEmail).success) {
    res.status(400).json({ error: 'Informe um e-mail de teste válido.' });
    return;
  }

  const [study] = await db.select().from(studies).where(eq(studies.id, studyId)).limit(1);
  if (!study) {
    res.status(404).json({ error: 'Estudo não encontrado.' });
    return;
  }

  const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
  const html = buildStudyEmailHtml({
    title: study.title,
    bibleReference: study.bibleReference,
    publishDateSp: study.publishDateSp || getTodaySaoPaulo(),
    slug: study.slug,
    coverImageUrl: study.coverImageUrl,
    excerpt: study.excerpt,
    contentHtml: study.contentHtml,
    truthOfTheDay: study.truthOfTheDay,
    mode,
    unsubscribeUrl: `${appUrl}/newsletter/cancelar?token=teste`,
    appUrl,
  });

  const finalSubject = subject || `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`;
  const result = await sendTestNewsletterEmail(toEmail, finalSubject, html);

  await db.insert(newsletters).values({
    studyId: study.id,
    subject: `[TESTE] ${finalSubject}`,
    mode,
    status: result.sent ? 'enviado' : 'falha',
    lastError: result.error || '',
    sentAt: result.sent ? new Date() : null,
    isTest: true,
    createdByEmail: req.adminRecord!.email,
  });

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'newsletter.test_send',
    entityType: 'newsletter',
    entityId: study.id,
    details: { toEmail, mode, sent: result.sent, pendingConfig: result.pendingConfig },
  });

  if (result.pendingConfig) {
    res.status(422).json({ error: result.error, pendingConfig: true });
    return;
  }
  if (!result.sent) {
    res.status(502).json({ error: result.error || 'Falha ao enviar teste.' });
    return;
  }
  res.json({ ok: true, message: `E-mail de teste enviado para ${toEmail}.` });
});

adminRouter.post('/newsletters/send', requireOwner, async (req: AuthRequest, res: Response) => {
  const studyId = parseInt(String(req.body?.studyId || '0'), 10);
  const mode = req.body?.mode === 'full' ? 'full' : 'summary';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : undefined;
  const previewText = typeof req.body?.previewText === 'string' ? req.body.previewText.trim() : undefined;
  const scheduledForSp = typeof req.body?.scheduledForSp === 'string' ? req.body.scheduledForSp.trim() : '';

  if (scheduledForSp) {
    const scheduledUtc = saoPauloLocalToUtc(scheduledForSp);
    if (!scheduledUtc) {
      res.status(400).json({ error: 'Data/hora de agendamento inválida.' });
      return;
    }
    const [study] = await db
      .select()
      .from(studies)
      .where(and(eq(studies.id, studyId), isNull(studies.deletedAt)))
      .limit(1);
    if (!study || study.isDemo) {
      res.status(400).json({ error: 'Estudo inválido ou demonstrativo.' });
      return;
    }
    if (study.status !== 'publicado') {
      res.status(400).json({ error: 'A newsletter avulsa só pode ser agendada para um estudo já publicado.' });
      return;
    }
    const [nl] = await db
      .insert(newsletters)
      .values({
        studyId: study.id,
        subject: subject || `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`,
        previewText: previewText || study.excerpt.slice(0, 140),
        mode,
        status: 'agendado',
        scheduledForUtc: scheduledUtc,
        isTest: false,
        createdByEmail: req.adminRecord!.email,
      })
      .onConflictDoUpdate({
        target: newsletters.studyId,
        targetWhere: sql`${newsletters.isTest} = false AND ${newsletters.studyId} IS NOT NULL`,
        set: {
          subject: subject || `Estudo Bíblico Diário | ${study.bibleReference || 'Escrituras'} – ${study.title}`,
          previewText: previewText || study.excerpt.slice(0, 140),
          mode,
          status: 'agendado',
          scheduledForUtc: scheduledUtc,
          updatedAt: new Date(),
        },
        setWhere: sql`${newsletters.status} NOT IN ('enviado', 'enviando')`,
      })
      .returning();
    if (!nl) {
      res.status(409).json({ error: 'Este estudo já possui uma newsletter enviada ou em envio.' });
      return;
    }
    await logAdminAction({
      adminId: req.adminRecord!.id,
      adminEmail: req.adminRecord!.email,
      action: 'newsletter.schedule',
      entityType: 'newsletter',
      entityId: nl.id,
      details: { studyId: study.id, mode, scheduledForSp },
    });
    res.json({ ok: true, scheduled: true, newsletter: nl });
    return;
  }

  const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
  const result = await dispatchNewsletterForStudy(studyId, {
    mode,
    subject,
    previewText,
    createdByEmail: req.adminRecord!.email,
    appUrl,
  });

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'newsletter.send',
    entityType: 'newsletter',
    entityId: result.newsletterId,
    details: {
      studyId,
      mode,
      ok: result.ok,
      pendingConfig: result.pendingConfig,
      blockedPendingUnsubscribe: result.blockedPendingUnsubscribe,
      needsReconciliation: result.needsReconciliation,
    },
  });

  if (!result.ok) {
    const conflict = result.duplicate || result.blockedPendingUnsubscribe || result.needsReconciliation;
    res.status(conflict ? 409 : 422).json(result);
    return;
  }
  res.json(result);
});

// Scheduler manual check + history
adminRouter.get('/scheduler/runs', async (_req: AuthRequest, res: Response) => {
  const runs = await db.select().from(schedulerRuns).orderBy(desc(schedulerRuns.startedAt)).limit(25);
  res.json({
    runs,
    configured: Boolean(process.env['SCHEDULER_SECRET']?.trim()),
  });
});

adminRouter.post('/scheduler/run', async (req: AuthRequest, res: Response) => {
  const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
  const result = await runScheduledJobs(appUrl, { manual: true });
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'scheduler.manual_run',
    entityType: 'scheduler',
    entityId: result.runId ?? undefined,
    details: result,
  });
  res.json(result);
});

// Admin management (owner-only, strict revocation support!)
adminRouter.get('/admins', requireOwner, async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(admins).orderBy(asc(admins.createdAt));
  res.json({ items: rows });
});

adminRouter.post('/admins', requireOwner, async (req: AuthRequest, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
  const role = req.body?.role === 'owner' ? 'owner' : 'editor';

  if (!z.string().email().safeParse(email).success) {
    res.status(400).json({ error: 'Informe um e-mail válido.' });
    return;
  }

  const outcome = await db.transaction(async (tx) => {
    const activeOwners = await tx
      .select({ id: admins.id, email: admins.email })
      .from(admins)
      .where(and(eq(admins.role, 'owner'), eq(admins.active, true)));

    const existingTarget = activeOwners.find((o) => o.email.toLowerCase() === email);
    if (existingTarget && role !== 'owner' && activeOwners.length <= 1) {
      return { blocked: true as const, error: 'Não é possível rebaixar o último proprietário (owner) ativo.' };
    }

    const [created] = await tx
      .insert(admins)
      .values({ email, name, role, active: true })
      .onConflictDoUpdate({
        target: admins.email,
        set: { name: name || undefined, role, active: true, revokedAt: null },
      })
      .returning();

    return { blocked: false as const, admin: created };
  });

  if (outcome.blocked) {
    res.status(409).json({ error: outcome.error });
    return;
  }

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'admin.add',
    entityType: 'admin',
    entityId: outcome.admin.id,
    details: { email, role },
  });
  res.status(201).json({ admin: outcome.admin });
});

adminRouter.patch('/admins/:id', requireOwner, async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  const active = Boolean(req.body?.active);
  if (id === req.adminRecord!.id && !active) {
    res.status(400).json({ error: 'Você não pode revogar seu próprio acesso ativo.' });
    return;
  }

  const outcome = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(admins).where(eq(admins.id, id)).limit(1);
    if (!target) return { status: 404 as const, error: 'Administrador não encontrado.' };

    if (!active && target.role === 'owner' && target.active) {
      const activeOwners = await tx
        .select({ id: admins.id })
        .from(admins)
        .where(and(eq(admins.role, 'owner'), eq(admins.active, true)))
        .for('update');
      if (activeOwners.length <= 1) {
        return { status: 409 as const, error: 'Não é possível revogar o último proprietário (owner) ativo.' };
      }
    }

    const [updated] = await tx
      .update(admins)
      .set({
        active,
        revokedAt: active ? null : new Date(),
      })
      .where(eq(admins.id, id))
      .returning();

    return { status: 200 as const, admin: updated };
  });

  if (outcome.status !== 200) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: active ? 'admin.reactivate' : 'admin.revoke',
    entityType: 'admin',
    entityId: id,
    details: { email: outcome.admin.email },
  });
  res.json({ admin: outcome.admin });
});

// Audit logs & LGPD Data requests (owner-only)
adminRouter.get('/audit-logs', requireOwner, async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(adminAuditLogs).orderBy(desc(adminAuditLogs.createdAt)).limit(100);
  res.json({ items: rows });
});

adminRouter.get('/data-requests', requireOwner, async (_req: AuthRequest, res: Response) => {
  const rows = await db.select().from(dataRequests).orderBy(desc(dataRequests.createdAt));
  res.json({ items: rows });
});

adminRouter.post('/data-requests/:id/resolve', requireOwner, async (req: AuthRequest, res: Response) => {
  const id = parsePositiveId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return;
  }
  await db
    .update(dataRequests)
    .set({ status: 'concluida', resolvedAt: new Date() })
    .where(eq(dataRequests.id, id));
  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'lgpd.resolve_request',
    entityType: 'data_request',
    entityId: id,
  });
  res.json({ ok: true });
});

// Site settings & integrations status
adminRouter.get('/settings', requireOwner, async (_req: AuthRequest, res: Response) => {
  await ensureSeeded();
  const rows = await db.select().from(siteSettings);
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.valueText;
  res.json({
    settings: map,
    integrations: {
      gcs: getGcsStatus(),
      resend: getResendStatus(),
      schedulerConfigured: Boolean(process.env['SCHEDULER_SECRET']?.trim()),
      appUrl: process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL' ? process.env['APP_URL'] : null,
      ga4Configured: Boolean(map.ga4_measurement_id || process.env['GA4_MEASUREMENT_ID']?.trim()),
      gscConfigured: Boolean(map.gsc_verification_token || process.env['GSC_VERIFICATION_TOKEN']?.trim()),
    },
  });
});

adminRouter.put('/settings', requireOwner, async (req: AuthRequest, res: Response) => {
  const allowedKeys = new Set([
    'site_name',
    'site_slogan',
    'site_description',
    'reference_translation',
    'contact_email',
    'about_content',
    'privacy_content',
    'solas_text',
    'hero_title',
    'hero_subtitle',
    'ga4_measurement_id',
    'gsc_verification_token',
  ]);
  const incoming = req.body?.settings;
  if (!incoming || typeof incoming !== 'object') {
    res.status(400).json({ error: 'Configurações inválidas.' });
    return;
  }

  for (const [key, val] of Object.entries(incoming as Record<string, unknown>)) {
    if (!allowedKeys.has(key)) continue;
    const valueText = String(val ?? '');
    await db
      .insert(siteSettings)
      .values({ key, valueText, updatedByEmail: req.adminRecord!.email, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { valueText, updatedByEmail: req.adminRecord!.email, updatedAt: new Date() },
      });
  }

  await logAdminAction({
    adminId: req.adminRecord!.id,
    adminEmail: req.adminRecord!.email,
    action: 'settings.update',
    entityType: 'settings',
  });
  res.json({ ok: true });
});
