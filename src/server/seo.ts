import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { bibleBooks, siteSettings, studies } from '../db/schema.ts';
import { escapeHtml } from '../lib/sanitize.ts';
import { getBaseAppUrl } from './resend.ts';

interface SeoMeta {
  title: string;
  description: string;
  canonical: string;
  ogType: string;
  ogImage: string;
  robots: string;
  jsonLd?: Record<string, unknown>;
  ssrBodyHtml: string;
}

async function getSettingMap(): Promise<Record<string, string>> {
  const rows = await db.select().from(siteSettings);
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.valueText;
  return map;
}

export async function resolveSeoForPath(pathname: string, reqOrigin?: string): Promise<SeoMeta> {
  const baseUrl = getBaseAppUrl(reqOrigin);
  const settings = await getSettingMap();
  const siteName = settings.site_name || 'Raízes na Palavra';
  const defaultDesc = settings.site_description || 'Estudos bíblicos diários, capítulo por capítulo.';
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  // Block indexing on admin, newsletter actions, and internal pages
  if (cleanPath.startsWith('/admin') || cleanPath.startsWith('/newsletter/')) {
    return {
      title: cleanPath.startsWith('/admin') ? `Painel Administrativo | ${siteName}` : `Newsletter | ${siteName}`,
      description: defaultDesc,
      canonical: `${baseUrl}${cleanPath}`,
      ogType: 'website',
      ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
      robots: 'noindex, nofollow',
      ssrBodyHtml: '',
    };
  }

  // Individual study page
  const studyMatch = /^\/estudos\/([^/]+)$/.exec(cleanPath);
  if (studyMatch) {
    const slug = decodeURIComponent(studyMatch[1]);
    const [study] = await db
      .select()
      .from(studies)
      .where(and(eq(studies.slug, slug), eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
      .limit(1);

    if (study) {
      const ogImgRaw = study.ogImageUrl || study.coverImageUrl || '/images/study_mateus5_cover_1797800813596.jpg';
      const ogImage = ogImgRaw.startsWith('http') ? ogImgRaw : `${baseUrl}${ogImgRaw}`;
      const canonical = `${baseUrl}/estudos/${encodeURIComponent(study.slug)}`;
      const title = study.seoTitle || `${study.title}${study.bibleReference ? ` — ${study.bibleReference}` : ''} | ${siteName}`;
      const description = study.seoDescription || study.excerpt || defaultDesc;
      const robots = study.isDemo ? 'noindex, nofollow' : 'index, follow';

      return {
        title,
        description,
        canonical,
        ogType: 'article',
        ogImage,
        robots,
        jsonLd: study.isDemo
          ? undefined
          : {
              '@context': 'https://schema.org',
              '@type': 'Article',
              headline: study.title,
              description,
              image: [ogImage],
              datePublished: study.publishedAtUtc ? new Date(study.publishedAtUtc).toISOString() : undefined,
              dateModified: new Date(study.updatedAt).toISOString(),
              author: { '@type': 'Person', name: study.authorName || siteName },
              publisher: { '@type': 'Organization', name: siteName },
              mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
            },
        ssrBodyHtml: `<article style="max-width:720px;margin:0 auto;padding:48px 20px;font-family:Lora,Georgia,serif;color:#252822;">
          <p>${escapeHtml(study.bibleReference)} · ${escapeHtml(study.publishDateSp)}${study.isDemo ? ' · Exemplo demonstrativo' : ''}</p>
          <h1>${escapeHtml(study.title)}</h1>
          ${study.subtitle ? `<p>${escapeHtml(study.subtitle)}</p>` : ''}
          ${study.excerpt ? `<p>${escapeHtml(study.excerpt)}</p>` : ''}
          <div>${study.contentHtml}</div>
        </article>`,
      };
    }
  }

  // Library page
  if (cleanPath === '/estudos') {
    const recent = await db
      .select({ title: studies.title, slug: studies.slug, bibleReference: studies.bibleReference, excerpt: studies.excerpt })
      .from(studies)
      .where(and(eq(studies.status, 'publicado'), isNull(studies.deletedAt)))
      .orderBy(desc(studies.publishDateSp), desc(studies.publishedAtUtc))
      .limit(20);

    return {
      title: `Estudos Bíblicos | ${siteName}`,
      description: 'Biblioteca completa de estudos bíblicos diários organizados por livro, capítulo, testamento e tema.',
      canonical: `${baseUrl}/estudos`,
      ogType: 'website',
      ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
      robots: 'index, follow',
      ssrBodyHtml: `<main style="max-width:960px;margin:0 auto;padding:40px 20px;"><h1>Estudos Bíblicos</h1><ul>${recent
        .map((r) => `<li><a href="/estudos/${encodeURIComponent(r.slug)}">${escapeHtml(r.bibleReference ? `${r.bibleReference} — ` : '')}${escapeHtml(r.title)}</a><p>${escapeHtml(r.excerpt)}</p></li>`)
        .join('')}</ul></main>`,
    };
  }

  // Reading plan page
  if (cleanPath === '/plano-de-leitura') {
    const books = await db.select({ name: bibleBooks.name }).from(bibleBooks).orderBy(bibleBooks.orderIndex);
    return {
      title: `Plano de Leitura dos 66 Livros | ${siteName}`,
      description: 'Acompanhe a jornada editorial pelas Escrituras nos 66 livros do cânon protestante.',
      canonical: `${baseUrl}/plano-de-leitura`,
      ogType: 'website',
      ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
      robots: 'index, follow',
      ssrBodyHtml: `<main style="max-width:960px;margin:0 auto;padding:40px 20px;"><h1>Plano de Leitura Bíblica</h1><p>${books.map((b) => escapeHtml(b.name)).join(', ')}</p></main>`,
    };
  }

  if (cleanPath === '/sobre') {
    return {
      title: `Sobre | ${siteName}`,
      description: 'Propósito ministerial e fundamentação bíblica do projeto Raízes na Palavra.',
      canonical: `${baseUrl}/sobre`,
      ogType: 'website',
      ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
      robots: 'index, follow',
      ssrBodyHtml: `<main style="max-width:720px;margin:0 auto;padding:40px 20px;"><h1>Sobre o ${escapeHtml(siteName)}</h1><p>${escapeHtml(settings.about_content || '')}</p></main>`,
    };
  }

  if (cleanPath === '/privacidade') {
    return {
      title: `Política de Privacidade (LGPD) | ${siteName}`,
      description: 'Saiba como protegemos seus dados pessoais e como exercer seus direitos previstos na LGPD.',
      canonical: `${baseUrl}/privacidade`,
      ogType: 'website',
      ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
      robots: 'index, follow',
      ssrBodyHtml: `<main style="max-width:720px;margin:0 auto;padding:40px 20px;"><h1>Política de Privacidade</h1><p>${escapeHtml(settings.privacy_content || '')}</p></main>`,
    };
  }

  // Home page
  return {
    title: `${siteName} — Estudos Bíblicos Diários`,
    description: defaultDesc,
    canonical: `${baseUrl}/`,
    ogType: 'website',
    ogImage: `${baseUrl}/images/hero_open_bible_1797800813257.jpg`,
    robots: 'index, follow',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: siteName,
      url: `${baseUrl}/`,
      description: defaultDesc,
      inLanguage: 'pt-BR',
    },
    ssrBodyHtml: `<main style="max-width:960px;margin:0 auto;padding:40px 20px;"><h1>${escapeHtml(settings.hero_title || 'Cresça diariamente na Palavra de Deus.')}</h1><p>${escapeHtml(settings.hero_subtitle || defaultDesc)}</p></main>`,
  };
}

export function injectSeoIntoTemplate(templateHtml: string, seo: SeoMeta, gscToken?: string, ga4Id?: string): string {
  const tags = [
    `<title>${escapeHtml(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="robots" content="${escapeHtml(seo.robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    `<meta property="og:type" content="${escapeHtml(seo.ogType)}" />`,
    `<meta property="og:url" content="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:image" content="${escapeHtml(seo.ogImage)}" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(seo.ogImage)}" />`,
  ];

  if (gscToken) {
    tags.push(`<meta name="google-site-verification" content="${escapeHtml(gscToken)}" />`);
  }
  if (seo.jsonLd) {
    const safeJson = JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json">${safeJson}</script>`);
  }
  if (ga4Id && /^G-[A-Z0-9]+$/.test(ga4Id)) {
    tags.push(
      `<script>(function(){try{if(localStorage.getItem('raizes_analytics_consent')!=='granted')return;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=${ga4Id}';document.head.appendChild(s);window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga4Id}',{anonymize_ip:true});}catch(e){}})();</script>`,
    );
  }

  let html = templateHtml
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta name="description"[^>]*>/i, '')
    .replace(/<meta property="og:title"[^>]*>/i, '')
    .replace(/<meta property="og:description"[^>]*>/i, '')
    .replace(/<meta property="og:type"[^>]*>/i, '')
    .replace(/<meta property="og:locale"[^>]*>/i, '')
    .replace(/<meta name="twitter:card"[^>]*>/i, '');

  html = html.replace('</head>', `  ${tags.join('\n  ')}\n</head>`);
  html = html.replace('<!--SSR_OUTLET-->', seo.ssrBodyHtml);
  return html;
}

export async function generateSitemapXml(reqOrigin?: string): Promise<string> {
  const baseUrl = getBaseAppUrl(reqOrigin);
  // Strictly exclude demo studies, drafts, scheduled, archived, and trashed items
  const liveStudies = await db
    .select({ slug: studies.slug, updatedAt: studies.updatedAt })
    .from(studies)
    .where(and(eq(studies.status, 'publicado'), eq(studies.isDemo, false), isNull(studies.deletedAt)))
    .orderBy(desc(studies.publishDateSp));

  const urls = [
    { loc: `${baseUrl}/`, priority: '1.0', changefreq: 'daily', lastmod: new Date().toISOString() },
    { loc: `${baseUrl}/estudos`, priority: '0.9', changefreq: 'daily', lastmod: new Date().toISOString() },
    { loc: `${baseUrl}/plano-de-leitura`, priority: '0.8', changefreq: 'weekly', lastmod: new Date().toISOString() },
    { loc: `${baseUrl}/sobre`, priority: '0.6', changefreq: 'monthly', lastmod: new Date().toISOString() },
    { loc: `${baseUrl}/privacidade`, priority: '0.4', changefreq: 'yearly', lastmod: new Date().toISOString() },
    ...liveStudies.map((s) => ({
      loc: `${baseUrl}/estudos/${encodeURIComponent(s.slug)}`,
      priority: '0.8',
      changefreq: 'monthly',
      lastmod: new Date(s.updatedAt).toISOString(),
    })),
  ];

  const body = urls
    .map(
      (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>`;
}

export function generateRobotsTxt(reqOrigin?: string): string {
  const baseUrl = getBaseAppUrl(reqOrigin);
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /admin/
Disallow: /api/
Disallow: /newsletter/

Sitemap: ${baseUrl}/sitemap.xml
`;
}
