import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Link2,
  List,
  Minus,
  Moon,
  Plus,
  Printer,
  Share2,
  Sun,
} from 'lucide-react';
import { EditorialImage } from '../components/EditorialImage.tsx';
import { NewsletterForm } from '../components/NewsletterForm.tsx';
import { formatDatePtBr, slugify } from '../lib/format.ts';
import type { StudyDetail, StudySummary } from '../types.ts';

interface StudyDetailPageProps {
  slug: string;
  onNavigate: (path: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

interface TocItem {
  id: string;
  text: string;
  level: number;
}

interface NeighborLink {
  id: number;
  slug: string;
  title: string;
  bibleReference: string;
  publishDateSp: string;
}

export function StudyDetailPage({ slug, onNavigate, theme, onToggleTheme }: StudyDetailPageProps) {
  const [study, setStudy] = useState<StudyDetail | null>(null);
  const [prevStudy, setPrevStudy] = useState<NeighborLink | null>(null);
  const [nextStudy, setNextStudy] = useState<NeighborLink | null>(null);
  const [related, setRelated] = useState<StudySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fontSize, setFontSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('raizes_font_size'));
      if (saved >= 15 && saved <= 24) return saved;
    } catch {
      // ignore
    }
    return 18;
  });
  const [progressPct, setProgressPct] = useState(0);
  const [copied, setCopied] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('raizes_font_size', String(fontSize));
    } catch {
      // ignore
    }
  }, [fontSize]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'auto' });

    fetch(`/api/public/studies/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const json = await res.json();
        if (json.redirectTo) {
          onNavigate(`/estudos/${json.redirectTo}`);
          return null;
        }
        if (!res.ok) throw new Error(json.error || 'Estudo não encontrado.');
        return json;
      })
      .then((json) => {
        if (!cancelled && json) {
          setStudy(json.study);
          setPrevStudy(json.prevStudy);
          setNextStudy(json.nextStudy);
          setRelated(json.relatedStudies || []);
          document.title = json.study.seoTitle || `${json.study.title} | Raízes na Palavra`;
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Estudo não encontrado.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, onNavigate]);

  // Reading progress indicator
  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      if (max <= 0) {
        setProgressPct(0);
        return;
      }
      setProgressPct(Math.min(100, Math.max(0, (window.scrollY / max) * 100)));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [study]);

  // Inject stable anchor IDs into headings and extract navigable TOC
  const { enhancedHtml, toc } = useMemo(() => {
    if (!study?.contentHtml) return { enhancedHtml: '', toc: [] as TocItem[] };
    const found: TocItem[] = [];
    const seen = new Map<string, number>();
    const html = study.contentHtml.replace(/<(h[23])([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, tag, attrs, inner) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      const baseId = slugify(plain) || 'secao';
      const count = seen.get(baseId) || 0;
      seen.set(baseId, count + 1);
      const id = count === 0 ? baseId : `${baseId}-${count + 1}`;
      found.push({ id, text: plain, level: tag.toLowerCase() === 'h2' ? 2 : 3 });
      const cleanAttrs = attrs.replace(/\s+id="[^"]*"/i, '');
      return `<${tag}${cleanAttrs} id="${id}">${inner}</${tag}>`;
    });
    return { enhancedHtml: html, toc: found };
  }, [study?.contentHtml]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const handleWhatsApp = () => {
    if (!study) return;
    const text = `${study.title}${study.bibleReference ? ` (${study.bibleReference})` : ''} — ${window.location.href}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 space-y-5 animate-pulse">
        <div className="h-3 w-40 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
        <div className="h-12 w-5/6 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
        <div className="aspect-[16/9] bg-[#EDE7D9] dark:bg-[#1E2722] rounded-md" />
        <div className="h-4 w-full bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
        <div className="h-4 w-11/12 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
      </div>
    );
  }

  if (error || !study) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Estudo não encontrado
        </h1>
        <p className="mt-3 font-reading text-sm text-[#65765D] dark:text-[#B9B09A]">
          {error || 'Este endereço pode ter sido alterado ou removido.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/estudos')}
          className="mt-6 px-5 py-2.5 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
        >
          Ver todos os estudos
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Slim reading progress bar pinned just below header */}
      <div className="no-print sticky top-16 z-30 h-[2px] w-full bg-[#E5DEC9]/60 dark:bg-[#242F28]">
        <div
          className="h-full bg-[#B49A65] transition-[width] duration-100"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Print-only editorial masthead */}
      <div className="print-only mb-8 pb-4 border-b border-[#CFC4AA]">
        <p className="font-display text-2xl font-semibold text-[#293D31]">Raízes na Palavra</p>
        <p className="text-xs text-[#776747]">Conhecendo as Escrituras. Vivendo o Evangelho.</p>
      </div>

      <article className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16">
        {/* Back link & Reading controls toolbar */}
        <div className="no-print max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3 mb-8 pb-4 border-b border-[#E5DEC9] dark:border-[#242F28]">
          <a
            href="/estudos"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/estudos');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar aos estudos
          </a>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center border border-[#DFD7C4] dark:border-[#2E3A33] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(15, s - 1))}
                aria-label="Diminuir fonte"
                className="p-1.5 text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0] cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-[11px] font-medium text-[#776747] dark:text-[#C9B282] tabular-nums">
                A {fontSize}
              </span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(24, s + 1))}
                aria-label="Aumentar fonte"
                className="p-1.5 text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Alternar modo claro e escuro"
              className="p-2 rounded-md border border-[#DFD7C4] dark:border-[#2E3A33] bg-[#FFFFFF] dark:bg-[#19211C] text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              aria-label="Imprimir ou exportar em PDF"
              title="Imprimir / Exportar PDF"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[#DFD7C4] dark:border-[#2E3A33] bg-[#FFFFFF] dark:bg-[#19211C] text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </button>
          </div>
        </div>

        {/* Study Header */}
        <header className="max-w-3xl mx-auto text-center">
          <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
            {study.studyNumber ? `Estudo nº ${study.studyNumber} · ` : ''}
            {formatDatePtBr(study.publishDateSp)}
            {study.isDemo ? ' · Exemplo demonstrativo' : ''}
          </p>

          <h1 className="mt-4 font-display text-4xl sm:text-5xl font-semibold leading-[1.12] text-[#293D31] dark:text-[#ECE7DA]">
            {study.title}
          </h1>

          {study.subtitle && (
            <p className="mt-3 font-reading italic text-lg text-[#65765D] dark:text-[#C4BCA8]">
              {study.subtitle}
            </p>
          )}

          <p className="mt-4 text-sm font-sans text-[#776747] dark:text-[#C9B282]">
            {study.bibleReference && (
              <strong className="font-semibold text-[#293D31] dark:text-[#E5DAC1]">
                {study.bibleReference}
              </strong>
            )}
            {study.bibleReference && <span aria-hidden="true"> · </span>}
            <span>{study.authorName}</span>
            <span aria-hidden="true"> · </span>
            <span>{study.readingTimeMinutes} min de leitura</span>
          </p>

          {study.isDemo && (
            <div className="mt-5 px-4 py-3 rounded-md border border-[#DFD7C4] dark:border-[#344037] bg-[#F4EFE4] dark:bg-[#1B231E] text-xs text-[#776747] dark:text-[#C9B282] text-left">
              <strong>Estudo demonstrativo:</strong> este conteúdo serve apenas para validação visual e de leitura. Não é contabilizado no progresso bíblico real, não é enviado por newsletter e não é indexado em buscadores. Pode ser excluído definitivamente no painel administrativo.
            </div>
          )}
        </header>

        {/* Cover Image */}
        {study.coverImageUrl && (
          <figure className="max-w-4xl mx-auto my-8 sm:my-10">
            <div className="rounded-md overflow-hidden border border-[#E5DEC9] dark:border-[#242F28]">
              <EditorialImage
                src={study.coverImageUrl}
                alt={study.coverImageAlt || study.title}
                aspectClass="aspect-[16/9]"
                fallbackLabel={study.bibleReference || study.title}
              />
            </div>
            {study.coverImageAlt && (
              <figcaption className="mt-2.5 text-center font-reading italic text-xs text-[#776747] dark:text-[#AFA38A]">
                {study.coverImageAlt}
              </figcaption>
            )}
          </figure>
        )}

        {/* Asymmetric Reading Grid with Navigable Table of Contents */}
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 mt-8">
          {/* Desktop TOC Sidebar */}
          {toc.length >= 2 && (
            <aside className="no-print hidden lg:block lg:col-span-3">
              <div className="sticky top-28 pr-4">
                <p className="text-[11px] font-sans uppercase tracking-[0.14em] text-[#776747] dark:text-[#C9B282] mb-3">
                  Sumário do estudo
                </p>
                <nav className="space-y-2 border-t border-[#E5DEC9] dark:border-[#242F28] pt-3">
                  {toc.map((item) => (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      className={`block text-xs leading-snug text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0] transition-colors ${
                        item.level === 3 ? 'pl-3' : 'font-medium'
                      }`}
                    >
                      {item.text}
                    </a>
                  ))}
                </nav>
              </div>
            </aside>
          )}

          {/* Main Reading Column */}
          <div className={toc.length >= 2 ? 'lg:col-span-9 max-w-[680px]' : 'lg:col-span-12 max-w-[700px] mx-auto w-full'}>
            {/* Mobile collapsible TOC */}
            {toc.length >= 2 && (
              <div className="no-print lg:hidden mb-8 border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
                <button
                  type="button"
                  onClick={() => setTocOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <List className="w-4 h-4 text-[#776747] dark:text-[#C9B282]" />
                    Sumário deste estudo
                  </span>
                  <span className="text-[#776747]">{tocOpen ? 'Ocultar' : 'Exibir'}</span>
                </button>
                {tocOpen && (
                  <nav className="px-4 pb-4 space-y-2 border-t border-[#EDE7D9] dark:border-[#242F28] pt-3">
                    {toc.map((item) => (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        onClick={() => setTocOpen(false)}
                        className={`block text-xs text-[#65765D] dark:text-[#B9B09A] ${item.level === 3 ? 'pl-3' : 'font-medium'}`}
                      >
                        {item.text}
                      </a>
                    ))}
                  </nav>
                )}
              </div>
            )}

            {/* Main Prose Content */}
            <div
              className="editorial-prose"
              style={{ fontSize: `${fontSize}px` }}
              dangerouslySetInnerHTML={{ __html: enhancedHtml }}
            />

            {/* Recommended Hymns */}
            {study.hymns && study.hymns.length > 0 && (
              <section className="mt-12 pt-8 border-t border-[#E5DEC9] dark:border-[#242F28]">
                <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-4">
                  Louvores recomendados
                </h2>
                <ul className="space-y-3">
                  {study.hymns
                    .filter((h) => /^https?:\/\//i.test(String(h.url || '').trim()))
                    .map((h, i) => (
                    <li
                      key={`${h.url}-${i}`}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-[#EDE7D9] dark:border-[#242F28]"
                    >
                      <div>
                        <p className="font-reading font-medium text-base text-[#293D31] dark:text-[#ECE7DA]">
                          {h.title}
                        </p>
                        {h.artist && (
                          <p className="text-xs text-[#776747] dark:text-[#AFA38A]">
                            {h.artist} · {h.platform || 'Link externo'}
                          </p>
                        )}
                      </div>
                      <a
                        href={h.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#293D31] dark:text-[#C9B282] underline underline-offset-4 hover:text-[#65765D]"
                      >
                        Ouvir
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Truth to Carry Through the Day */}
            {study.truthOfTheDay && (
              <section className="mt-12 p-6 sm:p-8 rounded-md bg-[#293D31] text-[#FAF7F0] text-center">
                <p className="text-[11px] font-sans uppercase tracking-[0.16em] text-[#C9B282] mb-3">
                  Verdade para carregar durante o dia
                </p>
                <p className="font-display italic text-2xl sm:text-3xl leading-snug">
                  “{study.truthOfTheDay}”
                </p>
              </section>
            )}

            {/* Daily Reflection Artwork */}
            {study.reflectionImageUrl && (
              <figure className="mt-10 max-w-xl mx-auto">
                <div className="rounded-md overflow-hidden border border-[#E5DEC9] dark:border-[#242F28]">
                  <EditorialImage
                    src={study.reflectionImageUrl}
                    alt={study.reflectionImageAlt || 'Imagem da reflexão diária'}
                    aspectClass="aspect-[4/3]"
                  />
                </div>
                {study.reflectionImageAlt && (
                  <figcaption className="mt-2 text-center font-reading italic text-xs text-[#776747] dark:text-[#AFA38A]">
                    {study.reflectionImageAlt}
                  </figcaption>
                )}
              </figure>
            )}

            {/* Five Solas of the Reformation */}
            <div className="mt-12 py-6 border-y border-[#E5DEC9] dark:border-[#242F28] text-center">
              <p className="font-display italic text-base sm:text-lg text-[#776747] dark:text-[#C9B282]">
                Sola Scriptura • Sola Fide • Sola Gratia • Solus Christus • Soli Deo Gloria
              </p>
            </div>

            {/* Sharing & Actions */}
            <div className="no-print mt-8 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleWhatsApp}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Compartilhar no WhatsApp
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#DFD7C4] dark:border-[#2E3A33] text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  {copied ? 'Link copiado' : 'Copiar link'}
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#DFD7C4] dark:border-[#2E3A33] text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir / Salvar PDF
                </button>
              </div>
              {study.tags && study.tags.length > 0 && (
                <p className="text-xs text-[#776747] dark:text-[#AFA38A]">
                  {study.tags.map((t) => t.name).join(' · ')}
                </p>
              )}
            </div>

            {/* Previous / Next Study */}
            {(prevStudy || nextStudy) && (
              <nav className="no-print mt-12 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-8 border-t border-[#E5DEC9] dark:border-[#242F28]">
                {prevStudy ? (
                  <a
                    href={`/estudos/${prevStudy.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/estudos/${prevStudy.slug}`);
                    }}
                    className="p-4 rounded-md border border-[#E5DEC9] dark:border-[#242F28] hover:border-[#B49A65] transition-colors"
                  >
                    <span className="inline-flex items-center gap-1 text-xs text-[#776747] dark:text-[#C9B282]">
                      <ArrowLeft className="w-3.5 h-3.5" /> Estudo anterior
                    </span>
                    <p className="mt-1 font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                      {prevStudy.title}
                    </p>
                  </a>
                ) : (
                  <div />
                )}
                {nextStudy && (
                  <a
                    href={`/estudos/${nextStudy.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/estudos/${nextStudy.slug}`);
                    }}
                    className="p-4 rounded-md border border-[#E5DEC9] dark:border-[#242F28] hover:border-[#B49A65] transition-colors sm:text-right"
                  >
                    <span className="inline-flex items-center gap-1 text-xs text-[#776747] dark:text-[#C9B282]">
                      Próximo estudo <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                    <p className="mt-1 font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                      {nextStudy.title}
                    </p>
                  </a>
                )}
              </nav>
            )}

            {/* Newsletter Signup at Bottom */}
            <section className="no-print mt-14 p-6 sm:p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                Receba os próximos estudos gratuitamente
              </h2>
              <p className="mt-2 mb-6 font-reading text-sm text-[#65765D] dark:text-[#C4BCA8]">
                Um estudo bíblico todos os dias, de domingo a domingo, direto no seu e-mail.
              </p>
              <NewsletterForm source={`study-${study.id}`} />
            </section>
          </div>
        </div>

        {/* Related Studies */}
        {related.length > 0 && (
          <section className="no-print max-w-6xl mx-auto mt-16 pt-10 border-t border-[#E5DEC9] dark:border-[#242F28]">
            <h2 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-6">
              Estudos relacionados
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {related.map((r) => (
                <a
                  key={r.id}
                  href={`/estudos/${r.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/estudos/${r.slug}`);
                  }}
                  className="group block border-b border-[#E5DEC9] dark:border-[#242F28] pb-4"
                >
                  <p className="text-xs text-[#776747] dark:text-[#C9B282]">{r.bibleReference}</p>
                  <h3 className="mt-1 font-display text-xl font-semibold text-[#293D31] dark:text-[#ECE7DA] group-hover:text-[#65765D]">
                    {r.title}
                  </h3>
                </a>
              ))}
            </div>
          </section>
        )}
      </article>
    </div>
  );
}
