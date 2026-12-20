import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  bibleBooks,
  categories,
  siteSettings,
  studies,
  studyChapters,
  studyTemplates,
  tags,
  studyTags,
} from './schema.ts';
import { BIBLE_BOOKS_SEED } from './bible-books.ts';
import {
  DEFAULT_SITE_SETTINGS,
  DEFAULT_STUDY_TEMPLATE_HTML,
  DEMO_STUDY_HTML,
} from './seed-data.ts';
import { countWordsFromHtml, estimateReadingTimeMinutes, getTodaySaoPaulo } from '../lib/format.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Seed all 66 Bible books idempotently
  for (const book of BIBLE_BOOKS_SEED) {
    await db
      .insert(bibleBooks)
      .values(book)
      .onConflictDoNothing({ target: bibleBooks.orderIndex });
  }

  // 2. Seed default site settings idempotently
  for (const [key, valueText] of Object.entries(DEFAULT_SITE_SETTINGS)) {
    await db
      .insert(siteSettings)
      .values({ key, valueText, updatedByEmail: 'sistema' })
      .onConflictDoNothing({ target: siteSettings.key });
  }

  // 3. Seed default categories idempotently
  const defaultCategories = [
    { name: 'Estudo Bíblico Diário', slug: 'estudo-biblico-diario', description: 'Exposição capítulo por capítulo das Escrituras.' },
    { name: 'Evangelhos', slug: 'evangelhos', description: 'Vida, ensinos e obra redentora de Jesus Cristo.' },
    { name: 'Sermões e Reflexões', slug: 'sermoes-e-reflexoes', description: 'Meditações pastorais e aplicação prática.' },
  ];
  for (const cat of defaultCategories) {
    await db.insert(categories).values(cat).onConflictDoNothing({ target: categories.slug });
  }

  // 4. Seed initial optional editorial template if no templates exist
  const [{ tplCount }] = await db.select({ tplCount: count() }).from(studyTemplates);
  if (Number(tplCount) === 0) {
    await db.insert(studyTemplates).values({
      name: 'Estudo bíblico diário (modelo completo)',
      description: 'Estrutura opcional com leitura, contexto, exposição, referências cruzadas, verdades teológicas, aplicação, reflexão, oração e louvores.',
      contentHtml: DEFAULT_STUDY_TEMPLATE_HTML,
      contentJson: '{}',
      isDefault: true,
      createdByEmail: 'sistema',
    });
  }

  // 5. Seed the single demonstrative study ONLY if no studies exist at all (never re-adds after admin deletes it!)
  const [{ studyCount }] = await db.select({ studyCount: count() }).from(studies);
  const [{ seededFlag }] = await db
    .select({ seededFlag: count() })
    .from(siteSettings)
    .where(eq(siteSettings.key, 'demo_study_seeded'));

  if (Number(studyCount) === 0 && Number(seededFlag) === 0) {
    const [mateus] = await db
      .select()
      .from(bibleBooks)
      .where(eq(bibleBooks.slug, 'mateus'))
      .limit(1);
    const [cat] = await db
      .select()
      .from(categories)
      .where(eq(categories.slug, 'estudo-biblico-diario'))
      .limit(1);

    const words = countWordsFromHtml(DEMO_STUDY_HTML);
    const readingTime = estimateReadingTimeMinutes(words);
    const todaySp = getTodaySaoPaulo();

    const [inserted] = await db
      .insert(studies)
      .values({
        studyNumber: 1,
        title: 'O caráter dos cidadãos do Reino',
        subtitle: 'Exemplo demonstrativo — Sermão do Monte e as bem-aventuranças',
        excerpt: 'A verdadeira maturidade espiritual é demonstrada pela transformação do nosso caráter à semelhança de Cristo, começando pela pobreza de espírito e avançando até sermos sal da terra e luz do mundo.',
        slug: 'mateus-5-o-carater-dos-cidadaos-do-reino',
        authorName: 'Exemplo demonstrativo',
        coverImageUrl: '/src/assets/images/study_mateus5_cover_1797800813596.jpg',
        coverImageAlt: 'Bíblia aberta sobre mesa de madeira iluminada pela luz da manhã ao lado de ramo de oliveira',
        ogImageUrl: '/src/assets/images/study_mateus5_cover_1797800813596.jpg',
        bookId: mateus?.id ?? null,
        bibleReference: 'Mateus 5',
        readingTimeMinutes: readingTime,
        wordCount: words,
        contentHtml: DEMO_STUDY_HTML,
        contentJson: '{}',
        truthOfTheDay: 'No Reino de Deus, o caminho para cima começa em baixo: bem-aventurados são os que reconhecem sua total dependência da graça de Cristo.',
        reflectionImageUrl: '/src/assets/images/study_mateus5_reflection_1797800813486.jpg',
        reflectionImageAlt: 'Aquarela minimalista de colinas ao amanhecer com uma oliveira solitária em tons de verde e dourado',
        hymnsJson: JSON.stringify([
          {
            title: 'Hinos clássicos sobre o Reino e a Graça',
            artist: 'Seleção de exemplo',
            url: 'https://www.youtube.com/results?search_query=Soberano+Deus+hino+reformado',
            platform: 'YouTube',
          },
          {
            title: 'Hinos cristãos clássicos',
            artist: 'Seleção de exemplo',
            url: 'https://open.spotify.com/search/hinos%20cristaos%20classicos',
            platform: 'Spotify',
          },
        ]),
        seoTitle: 'Mateus 5 — O caráter dos cidadãos do Reino | Raízes na Palavra (Exemplo)',
        seoDescription: 'Estudo bíblico demonstrativo sobre Mateus 5 e o Sermão do Monte.',
        categoryId: cat?.id ?? null,
        status: 'publicado',
        isDemo: true,
        viewCount: 0,
        publishedAtUtc: new Date(),
        publishDateSp: todaySp,
        sendNewsletterOnPublish: false,
        newsletterMode: 'summary',
      })
      .returning();

    if (inserted && mateus) {
      await db
        .insert(studyChapters)
        .values({ studyId: inserted.id, bookId: mateus.id, chapterNumber: 5 })
        .onConflictDoNothing();
    }

    const demoTags = [
      { name: 'Sermão do Monte', slug: 'sermao-do-monte' },
      { name: 'Santificação', slug: 'santificacao' },
      { name: 'Evangelho', slug: 'evangelho' },
    ];
    for (const t of demoTags) {
      await db.insert(tags).values(t).onConflictDoNothing({ target: tags.slug });
      const [row] = await db.select().from(tags).where(eq(tags.slug, t.slug)).limit(1);
      if (row && inserted) {
        await db.insert(studyTags).values({ studyId: inserted.id, tagId: row.id }).onConflictDoNothing();
      }
    }

    await db
      .insert(siteSettings)
      .values({ key: 'demo_study_seeded', valueText: 'true', updatedByEmail: 'sistema' })
      .onConflictDoNothing({ target: siteSettings.key });
  }
}
