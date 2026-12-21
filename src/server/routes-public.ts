import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  bibleBooks,
  categories,
  consentLogs,
  dataRequests,
  siteSettings,
  slugRedirects,
  studies,
  studyChapters,
  studyTags,
  subscribers,
  tags,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import { getTodaySaoPaulo } from '../lib/format.ts';
import {
  generateOpaqueToken,
  getBaseAppUrl,
  hashToken,
  hmacIpHash,
  sendDoubleOptInEmail,
  syncContactToResend,
} from './resend.ts';
import { enqueueResendSyncJob } from './scheduler.ts';

export const publicRouter = Router();

// Bounded in-memory rate limiter for public forms (per IP) with periodic pruning
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_BUCKETS = 5_000;
function pruneRateBuckets(now: number) {
  for (const [k, v] of rateBuckets) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    const excess = rateBuckets.size - MAX_RATE_BUCKETS;
    let removed = 0;
    for (const k of rateBuckets.keys()) {
      rateBuckets.delete(k);
      if (++removed >= excess) break;
    }
  }
}
function checkRateLimit(key: string, maxRequests = 12, windowMs = 60_000): boolean {
  const now = Date.now();
  if (rateBuckets.size > 500) pruneRateBuckets(now);
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function computeRealProgress() {
  // Strictly count ONLY non-demo, published, non-deleted studies!
  const studiedRows = await db
    .selectDistinct({
      bookId: studyChapters.bookId,
      chapterNumber: studyChapters.chapterNumber,
    })
    .from(studyChapters)
    .innerJoin(studies, eq(studyChapters.studyId, studies.id))
    .where(and(eq(studies.status, 'publicado'), eq(studies.isDemo, false), isNull(studies.deletedAt)));

  const books = await db.select().from(bibleBooks).orderBy(asc(bibleBooks.orderIndex));
  const totalChapters = books.reduce((sum, b) => sum + b.chaptersCount, 0); // 1189

  const [{ publishedCount }] = await db
    .select({ publishedCount: sql<number>`count(*)::int` })
    .from(studies)
    .where(and(eq(studies.status, 'publicado'), eq(studies.isDemo, false), isNull(studies.deletedAt)));

  // Latest real study defines current book/chapter
  const [latestReal] = await db
    .select({
      id: studies.id,
      bookId: studies.bookId,
      bibleReference: studies.bibleReference,
      title: studies.title,
      publishDateSp: studies.publishDateSp,
    })
    .from(studies)
    .where(and(eq(studies.status, 'publicado'), eq(studies.isDemo, false), isNull(studies.deletedAt)))
    .orderBy(desc(studies.publishDateSp), desc(studies.publishedAtUtc))
    .limit(1);

  let currentBookName: string | null = null;
  let currentChapter: number | null = null;
  if (latestReal) {
    if (latestReal.bookId) {
      const book = books.find((b) => b.id === latestReal.bookId);
      currentBookName = book?.name ?? null;
    }
    const chaps = await db
      .select({ chapterNumber: studyChapters.chapterNumber })
      .from(studyChapters)
      .where(eq(studyChapters.studyId, latestReal.id))
      .orderBy(desc(studyChapters.chapterNumber))
      .limit(1);
    currentChapter = chaps[0]?.chapterNumber ?? null;
  }

  const studiedUniqueCount = studiedRows.length;
  const percent = totalChapters > 0 ? Number(((studiedUniqueCount / totalChapters) * 100).toFixed(2)) : 0;

  return {
    publishedStudiesCount: Number(publishedCount || 0),
    studiedChaptersCount: studiedUniqueCount,
    totalBibleChapters: totalChapters,
    percentComplete: percent,
    currentBookName,
    currentChapter,
    currentReference: latestReal?.bibleReference || null,
  };
}

async function attachTagsAndChapters<T extends { id: number; bookId: number | null }>(rows: T[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [chapRows, tagRows, booksRows] = await Promise.all([
    db.select().from(studyChapters).where(inArray(studyChapters.studyId, ids)),
    db
      .select({ studyId: studyTags.studyId, id: tags.id, name: tags.name, slug: tags.slug })
      .from(studyTags)
      .innerJoin(tags, eq(studyTags.tagId, tags.id))
      .where(inArray(studyTags.studyId, ids)),
    db.select().from(bibleBooks).orderBy(asc(bibleBooks.orderIndex)),
  ]);

  const bookMap = new Map(booksRows.map((b) => [b.id, b]));
  return rows.map((row) => ({
    ...row,
    book: row.bookId ? bookMap.get(row.bookId) ?? null : null,
    chapters: chapRows.filter((c) => c.studyId === row.id).map((c) => c.chapterNumber).sort((a, b) => a - b),
    tags: tagRows.filter((t) => t.studyId === row.id).map(({ id, name, slug }) => ({ id, name, slug })),
  }));
}

async function getPublicSettingsMap() {
  const rows = await db.select().from(siteSettings);
  const map: Record<string, string> = {};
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
  ]);
  for (const r of rows) {
    if (allowedKeys.has(r.key)) map[r.key] = r.valueText;
  }
  return map;
}

publicRouter.get('/home', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const todaySp = getTodaySaoPaulo();

    // Try exact study published for today in America/Sao_Paulo
    let [featured] = await db
      .select()
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt), eq(studies.publishDateSp, todaySp)))
      .orderBy(desc(studies.publishedAtUtc))
      .limit(1);

    let isTodayExact = Boolean(featured);

    if (!featured) {
      [featured] = await db
        .select()
        .from(studies)
        .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
        .orderBy(desc(studies.publishDateSp), desc(studies.publishedAtUtc))
        .limit(1);
    }

    const recentRaw = await db
      .select()
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
      .orderBy(desc(studies.publishDateSp), desc(studies.publishedAtUtc))
      .limit(7);

    const recentFiltered = featured
      ? recentRaw.filter((s) => s.id !== featured.id).slice(0, 6)
      : recentRaw.slice(0, 6);

    const [featuredEnriched, recentEnriched, progress, settings] = await Promise.all([
      featured ? attachTagsAndChapters([featured]) : Promise.resolve([]),
      attachTagsAndChapters(recentFiltered),
      computeRealProgress(),
      getPublicSettingsMap(),
    ]);

    res.json({
      todaySp,
      isTodayExact,
      featuredStudy: featuredEnriched[0] ?? null,
      recentStudies: recentEnriched,
      progress,
      settings,
    });
  } catch (err) {
    console.error('Error loading public home:', err);
    res.status(500).json({ error: 'Não foi possível carregar os estudos agora.' });
  }
});

publicRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const settings = await getPublicSettingsMap();
    res.json({ settings });
  } catch (err) {
    console.error('Error loading settings:', err);
    res.status(500).json({ error: 'Erro ao carregar configurações.' });
  }
});

publicRouter.get('/books', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const [books, catRows, tagRows] = await Promise.all([
      db.select().from(bibleBooks).orderBy(asc(bibleBooks.orderIndex)),
      db.select().from(categories).orderBy(asc(categories.name)),
      db.select().from(tags).orderBy(asc(tags.name)),
    ]);
    res.json({ books, categories: catRows, tags: tagRows });
  } catch (err) {
    console.error('Error loading books:', err);
    res.status(500).json({ error: 'Erro ao carregar livros bíblicos.' });
  }
});

publicRouter.get('/studies', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const testament = req.query.testament === 'AT' || req.query.testament === 'NT' ? req.query.testament : '';
    const bookSlug = typeof req.query.book === 'string' ? req.query.book.trim() : '';
    const chapterParam = typeof req.query.chapter === 'string' ? parseInt(req.query.chapter, 10) : NaN;
    const tagSlug = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
    const categorySlug = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const numberParam = typeof req.query.studyNumber === 'string' ? parseInt(req.query.studyNumber, 10) : NaN;
    const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const sort = req.query.sort === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(24, Math.max(6, parseInt(String(req.query.pageSize || '9'), 10) || 9));

    const conditions = [eq(studies.status, 'publicado'), isNull(studies.deletedAt)];

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(studies.title, pattern),
          ilike(studies.subtitle, pattern),
          ilike(studies.excerpt, pattern),
          ilike(studies.bibleReference, pattern),
          ilike(studies.contentHtml, pattern),
        )!,
      );
    }

    if (Number.isFinite(numberParam)) {
      conditions.push(eq(studies.studyNumber, numberParam));
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      conditions.push(eq(studies.publishDateSp, dateParam));
    }

    if (bookSlug) {
      const [book] = await db.select().from(bibleBooks).where(eq(bibleBooks.slug, bookSlug)).limit(1);
      if (!book) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      conditions.push(eq(studies.bookId, book.id));
    } else if (testament) {
      const testBooks = await db.select({ id: bibleBooks.id }).from(bibleBooks).where(eq(bibleBooks.testament, testament));
      if (testBooks.length === 0) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      conditions.push(inArray(studies.bookId, testBooks.map((b) => b.id)));
    }

    if (categorySlug) {
      const [cat] = await db.select().from(categories).where(eq(categories.slug, categorySlug)).limit(1);
      if (!cat) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      conditions.push(eq(studies.categoryId, cat.id));
    }

    if (Number.isFinite(chapterParam)) {
      const chapStudies = await db
        .select({ studyId: studyChapters.studyId })
        .from(studyChapters)
        .where(eq(studyChapters.chapterNumber, chapterParam));
      if (chapStudies.length === 0) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      conditions.push(inArray(studies.id, chapStudies.map((c) => c.studyId)));
    }

    if (tagSlug) {
      const [tag] = await db.select().from(tags).where(eq(tags.slug, tagSlug)).limit(1);
      if (!tag) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      const tagged = await db
        .select({ studyId: studyTags.studyId })
        .from(studyTags)
        .where(eq(studyTags.tagId, tag.id));
      if (tagged.length === 0) {
        res.json({ items: [], total: 0, page, pageSize, totalPages: 0 });
        return;
      }
      conditions.push(inArray(studies.id, tagged.map((t) => t.studyId)));
    }

    const whereClause = and(...conditions);
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(studies).where(whereClause);

    const orderCols =
      sort === 'asc'
        ? [asc(studies.publishDateSp), asc(studies.publishedAtUtc)]
        : [desc(studies.publishDateSp), desc(studies.publishedAtUtc)];

    const rows = await db
      .select({
        id: studies.id,
        studyNumber: studies.studyNumber,
        title: studies.title,
        subtitle: studies.subtitle,
        excerpt: studies.excerpt,
        slug: studies.slug,
        authorName: studies.authorName,
        coverImageUrl: studies.coverImageUrl,
        coverImageAlt: studies.coverImageAlt,
        bookId: studies.bookId,
        bibleReference: studies.bibleReference,
        readingTimeMinutes: studies.readingTimeMinutes,
        publishDateSp: studies.publishDateSp,
        publishedAtUtc: studies.publishedAtUtc,
        isDemo: studies.isDemo,
        categoryId: studies.categoryId,
      })
      .from(studies)
      .where(whereClause)
      .orderBy(...orderCols)
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const items = await attachTagsAndChapters(rows);
    res.json({
      items,
      total: Number(total || 0),
      page,
      pageSize,
      totalPages: Math.ceil(Number(total || 0) / pageSize),
    });
  } catch (err) {
    console.error('Error searching studies:', err);
    res.status(500).json({ error: 'Erro ao pesquisar estudos.' });
  }
});

publicRouter.get('/studies/:slug', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const rawSlug = String(req.params.slug || '').trim();
    const [study] = await db
      .select()
      .from(studies)
      .where(and(eq(studies.slug, rawSlug), eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
      .limit(1);

    if (!study) {
      // Check if an old slug has a 301 redirect target
      const [redirect] = await db
        .select()
        .from(slugRedirects)
        .where(eq(slugRedirects.oldSlug, rawSlug))
        .limit(1);
      if (redirect) {
        res.status(404).json({ redirectTo: redirect.newSlug });
        return;
      }
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }

    // Increment real view counter asynchronously
    db.update(studies)
      .set({ viewCount: sql`${studies.viewCount} + 1` })
      .where(eq(studies.id, study.id))
      .catch((err) => console.error('View increment failed:', err));

    const [enriched] = await attachTagsAndChapters([study]);

    // Previous and Next published studies
    const allPublished = await db
      .select({ id: studies.id, slug: studies.slug, title: studies.title, bibleReference: studies.bibleReference, publishDateSp: studies.publishDateSp })
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
      .orderBy(asc(studies.publishDateSp), asc(studies.id));

    const idx = allPublished.findIndex((s) => s.id === study.id);
    const prevStudy = idx > 0 ? allPublished[idx - 1] : null;
    const nextStudy = idx >= 0 && idx < allPublished.length - 1 ? allPublished[idx + 1] : null;

    // Related studies (same book or recent excluding current)
    const relatedRaw = await db
      .select({
        id: studies.id,
        studyNumber: studies.studyNumber,
        title: studies.title,
        excerpt: studies.excerpt,
        slug: studies.slug,
        coverImageUrl: studies.coverImageUrl,
        coverImageAlt: studies.coverImageAlt,
        bookId: studies.bookId,
        bibleReference: studies.bibleReference,
        readingTimeMinutes: studies.readingTimeMinutes,
        publishDateSp: studies.publishDateSp,
        isDemo: studies.isDemo,
      })
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt), sql`${studies.id} <> ${study.id}`))
      .orderBy(desc(studies.publishDateSp))
      .limit(3);

    const relatedStudies = await attachTagsAndChapters(relatedRaw);

    res.json({
      study: {
        ...enriched,
        hymns: (() => {
          try {
            return JSON.parse(study.hymnsJson || '[]');
          } catch {
            return [];
          }
        })(),
      },
      prevStudy,
      nextStudy,
      relatedStudies,
    });
  } catch (err) {
    console.error('Error loading study detail:', err);
    res.status(500).json({ error: 'Não foi possível abrir este estudo.' });
  }
});

publicRouter.get('/reading-plan', async (_req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const [books, progress, realLinks] = await Promise.all([
      db.select().from(bibleBooks).orderBy(asc(bibleBooks.orderIndex)),
      computeRealProgress(),
      db
        .select({
          bookId: studyChapters.bookId,
          chapterNumber: studyChapters.chapterNumber,
          slug: studies.slug,
          title: studies.title,
          publishDateSp: studies.publishDateSp,
        })
        .from(studyChapters)
        .innerJoin(studies, eq(studyChapters.studyId, studies.id))
        .where(and(eq(studies.status, 'publicado'), eq(studies.isDemo, false), isNull(studies.deletedAt)))
        .orderBy(desc(studies.publishDateSp)),
    ]);

    const booksWithChapters = books.map((b) => {
      const chapMap: Record<number, { slug: string; title: string; publishDateSp: string }> = {};
      for (const link of realLinks) {
        if (link.bookId === b.id && !chapMap[link.chapterNumber]) {
          chapMap[link.chapterNumber] = {
            slug: link.slug,
            title: link.title,
            publishDateSp: link.publishDateSp,
          };
        }
      }
      const studiedNumbers = Object.keys(chapMap).map(Number).sort((a, z) => a - z);
      return {
        ...b,
        studiedChapters: studiedNumbers,
        chapterLinks: chapMap,
        isCurrentBook: progress.currentBookName === b.name,
      };
    });

    res.json({
      progress,
      books: booksWithChapters,
    });
  } catch (err) {
    console.error('Error loading reading plan:', err);
    res.status(500).json({ error: 'Erro ao carregar plano de leitura.' });
  }
});

const subscribeSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.').max(180),
  firstName: z.string().trim().max(80).optional().default(''),
  consent: z.literal(true, { message: 'É necessário concordar com o recebimento da newsletter.' }),
  source: z.string().trim().max(40).optional().default('site'),
  website: z.string().optional().default(''), // honeypot
});

publicRouter.post('/newsletter/subscribe', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`sub:${ip}`, 8, 60_000)) {
    res.status(429).json({ error: 'Muitas tentativas. Aguarde um instante e tente novamente.' });
    return;
  }

  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    return;
  }

  // Honeypot trap — respond softly without storing bot data
  if (parsed.data.website) {
    res.json({
      ok: true,
      message: 'Se este endereço estiver elegível, você receberá um e-mail de confirmação em instantes.',
    });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const firstName = parsed.data.firstName.trim();
  let ipHash: string;
  try {
    ipHash = hmacIpHash(ip);
  } catch (err) {
    console.warn('Newsletter subscribe blocked — missing production HMAC secret:', err instanceof Error ? err.message : err);
    res.status(503).json({
      error: 'As inscrições na newsletter aguardam a configuração de segurança (CONSENT_IP_HMAC_SECRET) no servidor de produção.',
    });
    return;
  }
  const rawConfirmToken = generateOpaqueToken();
  const confirmTokenHash = hashToken(rawConfirmToken);
  const confirmTokenExpiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours
  const rawUnsubToken = generateOpaqueToken();
  const unsubscribeTokenHash = hashToken(rawUnsubToken);

  try {
    const existingRows = await db.select().from(subscribers).where(eq(subscribers.email, email)).limit(1);
    let subscriber = existingRows[0];

    if (subscriber && subscriber.status === 'ativo') {
      // Privacy-preserving duplicate message
      res.json({
        ok: true,
        alreadySubscribed: true,
        message: 'Este endereço já está inscrito na nossa newsletter diária. Que Deus abençoe sua leitura!',
      });
      return;
    }

    if (subscriber && subscriber.status === 'suprimido') {
      res.status(400).json({
        error: 'Este endereço está temporariamente bloqueado por rejeição anterior. Entre em contato pela página de Privacidade.',
      });
      return;
    }

    const now = new Date();
    const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
    const WINDOW_24H_MS = 24 * 60 * 60 * 1000;
    const MAX_SENDS_24H = 3;

    if (!subscriber) {
      const [inserted] = await db
        .insert(subscribers)
        .values({
          email,
          firstName,
          status: 'pendente',
          confirmTokenHash,
          confirmTokenExpiresAt,
          confirmSentCount: 1,
          confirmLastSentAt: now,
          unsubscribeTokenHash,
        })
        .returning();
      subscriber = inserted;
    } else {
      const lastSentMs = subscriber.confirmLastSentAt ? new Date(subscriber.confirmLastSentAt).getTime() : 0;
      const elapsedMs = lastSentMs ? now.getTime() - lastSentMs : Infinity;
      const withinWindow = elapsedMs < WINDOW_24H_MS;
      const currentCount = withinWindow ? Number(subscriber.confirmSentCount || 0) : 0;

      if (subscriber.status === 'pendente' && elapsedMs < COOLDOWN_MS) {
        res.status(429).json({
          error: 'Já enviamos um link de confirmação recentemente. Aguarde 10 minutos antes de solicitar um novo envio.',
        });
        return;
      }

      if (subscriber.status === 'pendente' && currentCount >= MAX_SENDS_24H) {
        res.status(429).json({
          error: 'Limite diário de reenvios de confirmação atingido (3 por 24 horas). Verifique sua caixa de spam ou tente novamente amanhã.',
        });
        return;
      }

      const [updated] = await db
        .update(subscribers)
        .set({
          firstName: firstName || subscriber.firstName,
          status: 'pendente',
          confirmTokenHash,
          confirmTokenExpiresAt,
          confirmSentCount: currentCount + 1,
          confirmLastSentAt: now,
          unsubscribeTokenHash: subscriber.unsubscribeTokenHash || unsubscribeTokenHash,
          updatedAt: now,
        })
        .where(eq(subscribers.id, subscriber.id))
        .returning();
      subscriber = updated;
    }

    await db.insert(consentLogs).values({
      subscriberId: subscriber.id,
      email,
      consentTextVersion: 'v1-lgpd-2026',
      source: parsed.data.source,
      ipHash,
    });

    const appUrl = getBaseAppUrl(`${req.protocol}://${req.get('host')}`);
    const confirmUrl = `${appUrl}/newsletter/confirmar?token=${encodeURIComponent(rawConfirmToken)}`;
    const mailResult = await sendDoubleOptInEmail(email, firstName, confirmUrl);

    if (mailResult.pendingConfig) {
      res.status(202).json({
        ok: true,
        pendingProvider: true,
        message:
          'Seu pedido e consentimento foram registrados com segurança. O disparo automático do e-mail de confirmação aguarda a configuração externa do serviço Resend.',
      });
      return;
    }

    if (!mailResult.sent) {
      res.status(502).json({
        error: 'Registramos seu pedido, mas não foi possível enviar o e-mail de confirmação agora. Tente novamente mais tarde.',
      });
      return;
    }

    res.json({
      ok: true,
      message: 'Quase lá! Enviamos um e-mail de confirmação para sua caixa de entrada. Clique no link para ativar o recebimento diário.',
    });
  } catch (err) {
    console.error('Subscription error:', err);
    res.status(500).json({ error: 'Não foi possível concluir sua inscrição agora.' });
  }
});

publicRouter.post('/newsletter/confirm', async (req: Request, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'Token de confirmação inválido.' });
    return;
  }

  try {
    const tokenHash = hashToken(token);
    const [sub] = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.confirmTokenHash, tokenHash))
      .limit(1);

    if (!sub) {
      res.status(404).json({ error: 'Link de confirmação inválido ou já utilizado.' });
      return;
    }

    if (sub.confirmTokenExpiresAt && new Date(sub.confirmTokenExpiresAt).getTime() < Date.now()) {
      res.status(410).json({ error: 'Este link de confirmação expirou (validade de 48h). Solicite uma nova inscrição no site.' });
      return;
    }

    const syncRes = await syncContactToResend(sub.email, sub.firstName, false);
    const syncPending = !syncRes.pendingConfig && Boolean(syncRes.error);
    if (syncPending) {
      await enqueueResendSyncJob({
        subscriberId: sub.id,
        email: sub.email,
        firstName: sub.firstName,
        operation: 'upsert_active',
        lastError: syncRes.error,
      });
    }
    await db
      .update(subscribers)
      .set({
        status: 'ativo',
        confirmTokenHash: null,
        confirmTokenExpiresAt: null,
        confirmedAt: new Date(),
        resendContactId: syncRes.contactId || sub.resendContactId,
        resendSyncPending: syncPending,
        suppressedReason: '',
        updatedAt: new Date(),
      })
      .where(eq(subscribers.id, sub.id));

    res.json({
      ok: true,
      message: 'Assinatura confirmada! A partir do próximo envio você receberá nossos estudos bíblicos diários.',
    });
  } catch (err) {
    console.error('Confirm subscription error:', err);
    res.status(500).json({ error: 'Erro ao confirmar assinatura.' });
  }
});

publicRouter.post('/newsletter/unsubscribe', async (req: Request, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'Link de cancelamento inválido.' });
    return;
  }

  try {
    const tokenHash = hashToken(token);
    const [sub] = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.unsubscribeTokenHash, tokenHash))
      .limit(1);

    if (!sub) {
      res.status(404).json({ error: 'Não encontramos uma assinatura ativa vinculada a este link.' });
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
      .where(eq(subscribers.id, sub.id));

    res.json({
      ok: true,
      message: 'Sua assinatura foi cancelada com sucesso. Você não receberá mais nossos e-mails diários.',
    });
  } catch (err) {
    console.error('Unsubscribe error:', err);
    res.status(500).json({ error: 'Erro ao cancelar assinatura.' });
  }
});

const dataReqSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.').max(180),
  requestType: z.enum(['acesso', 'exclusao', 'correcao']),
  message: z.string().trim().max(1500).optional().default(''),
  website: z.string().optional().default(''),
});

publicRouter.post('/privacy/request', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`lgpd:${ip}`, 5, 60_000)) {
    res.status(429).json({ error: 'Muitas solicitações. Tente novamente mais tarde.' });
    return;
  }

  const parsed = dataReqSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Verifique os campos informados.' });
    return;
  }
  if (parsed.data.website) {
    res.json({ ok: true, message: 'Solicitação recebida com sucesso.' });
    return;
  }

  try {
    await db.insert(dataRequests).values({
      email: parsed.data.email.toLowerCase(),
      requestType: parsed.data.requestType,
      message: parsed.data.message,
      status: 'aberta',
    });
    res.json({
      ok: true,
      message: 'Sua solicitação referente à LGPD foi registrada e será atendida pelo responsável.',
    });
  } catch (err) {
    console.error('LGPD request error:', err);
    res.status(500).json({ error: 'Erro ao registrar sua solicitação.' });
  }
});
