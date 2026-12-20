import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, ChevronRight } from 'lucide-react';
import { EditorialImage } from '../components/EditorialImage.tsx';
import { NewsletterForm } from '../components/NewsletterForm.tsx';
import { formatDatePtBr } from '../lib/format.ts';
import type { JourneyProgress, SiteSettingsMap, StudySummary } from '../types.ts';

interface HomePageProps {
  onNavigate: (path: string) => void;
  onSettingsLoaded?: (settings: SiteSettingsMap) => void;
}

interface HomeResponse {
  todaySp: string;
  isTodayExact: boolean;
  featuredStudy: StudySummary | null;
  recentStudies: StudySummary[];
  progress: JourneyProgress;
  settings: SiteSettingsMap;
}

export function HomePage({ onNavigate, onSettingsLoaded }: HomePageProps) {
  const [data, setData] = useState<HomeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/home')
      .then(async (res) => {
        if (!res.ok) throw new Error('Falha ao carregar');
        return (await res.json()) as HomeResponse;
      })
      .then((json) => {
        if (!cancelled) {
          setData(json);
          onSettingsLoaded?.(json.settings);
        }
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível carregar os estudos neste momento.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onSettingsLoaded]);

  const scrollToNewsletter = () => {
    document.getElementById('newsletter')?.scrollIntoView({ behavior: 'smooth' });
  };

  const heroTitle = data?.settings?.hero_title || 'Cresça diariamente na Palavra de Deus.';
  const heroSubtitle =
    data?.settings?.hero_subtitle ||
    'Uma jornada pelas Escrituras, capítulo por capítulo, conhecendo mais a Deus e vivendo uma fé fundamentada no Evangelho.';

  const featured = data?.featuredStudy;
  const recent = data?.recentStudies || [];
  const progress = data?.progress;

  return (
    <div>
      {/* Hero Section — Deep Forest Green honoring the visual concept */}
      <section className="bg-[#293D31] text-[#FAF7F0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 text-center lg:text-left">
              <p className="text-xs font-sans tracking-[0.18em] uppercase text-[#C9B282] mb-4">
                De domingo a domingo
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.6rem] font-semibold leading-[1.08] tracking-tight text-[#FAF7F0]">
                {heroTitle}
              </h1>
              <p className="mt-5 font-reading text-base sm:text-lg leading-relaxed text-[#E9E2D2]/90 max-w-xl mx-auto lg:mx-0">
                {heroSubtitle}
              </p>
              <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3">
                <button
                  type="button"
                  onClick={() =>
                    featured ? onNavigate(`/estudos/${featured.slug}`) : onNavigate('/estudos')
                  }
                  className="px-6 py-3 rounded-md bg-[#B49A65] text-[#1D2B22] font-sans text-sm font-semibold hover:bg-[#C4AB76] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Ler estudo de hoje
                </button>
                <button
                  type="button"
                  onClick={scrollToNewsletter}
                  className="px-6 py-3 rounded-md border border-[#FAF7F0]/35 text-[#FAF7F0] font-sans text-sm font-medium hover:bg-[#FAF7F0]/10 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Receber estudos por e-mail
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 hidden sm:block">
              <EditorialImage
                src="/src/assets/images/hero_open_bible_1797800813257.jpg"
                alt="Bíblia aberta diante de montanhas serenas ao amanhecer"
                aspectClass="aspect-[16/10]"
                className="rounded-md border border-[#FAF7F0]/15 shadow-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="max-w-3xl mx-auto px-4 py-12 text-center">
          <p className="text-sm text-[#9B2C2C] dark:text-[#F4A6A6]">{error}</p>
        </div>
      )}

      {/* Featured Study of the Day */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-10">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center animate-pulse">
            <div className="lg:col-span-7 aspect-[16/9] bg-[#EDE7D9] dark:bg-[#1E2722] rounded-md" />
            <div className="lg:col-span-5 space-y-4">
              <div className="h-3 w-40 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
              <div className="h-10 w-5/6 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
              <div className="h-4 w-full bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
              <div className="h-4 w-2/3 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
            </div>
          </div>
        ) : featured ? (
          <article className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-7">
              <a
                href={`/estudos/${featured.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/estudos/${featured.slug}`);
                }}
                className="block rounded-md overflow-hidden border border-[#E5DEC9] dark:border-[#242F28]"
              >
                <EditorialImage
                  src={featured.coverImageUrl || '/src/assets/images/study_mateus5_cover_1797800813596.jpg'}
                  alt={featured.coverImageAlt || featured.title}
                  aspectClass="aspect-[16/10]"
                  fallbackLabel={featured.bibleReference || featured.title}
                />
              </a>
            </div>
            <div className="lg:col-span-5 flex flex-col">
              <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
                {data?.isTodayExact ? 'Estudo do dia' : 'Estudo mais recente'}
                {featured.isDemo ? ' · Exemplo demonstrativo' : ''}
              </p>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl font-semibold leading-tight text-[#293D31] dark:text-[#ECE7DA]">
                <a
                  href={`/estudos/${featured.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/estudos/${featured.slug}`);
                  }}
                  className="hover:text-[#65765D] dark:hover:text-[#C9B282] transition-colors"
                >
                  {featured.title}
                </a>
              </h2>
              <p className="mt-3 text-xs font-sans text-[#776747] dark:text-[#B9B09A] flex flex-wrap items-center gap-x-2 gap-y-1">
                {featured.studyNumber && <span>Estudo nº {featured.studyNumber}</span>}
                {featured.studyNumber && <span aria-hidden="true">·</span>}
                {featured.bibleReference && <span className="font-medium text-[#293D31] dark:text-[#D9C498]">{featured.bibleReference}</span>}
                {featured.bibleReference && <span aria-hidden="true">·</span>}
                <span>{formatDatePtBr(featured.publishDateSp)}</span>
                <span aria-hidden="true">·</span>
                <span>{featured.readingTimeMinutes} min de leitura</span>
              </p>
              <p className="mt-4 font-reading text-base leading-relaxed text-[#252822]/90 dark:text-[#DED8C8]">
                {featured.excerpt}
              </p>
              <div className="mt-6">
                <a
                  href={`/estudos/${featured.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/estudos/${featured.slug}`);
                  }}
                  className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-6 py-3 rounded-md bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] dark:hover:bg-[#C9B282] text-sm font-medium transition-colors"
                >
                  Ler estudo completo
                  <ArrowRight className="w-4 h-4" />
                </a>
              </div>
              {featured.isDemo && (
                <p className="mt-3 text-xs text-[#776747] dark:text-[#AFA38A]">
                  Conteúdo ilustrativo para validação editorial. Não contabilizado no progresso real nem indexado no Google.
                </p>
              )}
            </div>
          </article>
        ) : (
          <div className="py-12 px-6 rounded-md border border-[#E5DEC9] dark:border-[#242F28] bg-[#FFFFFF] dark:bg-[#19211C] text-center">
            <BookOpen className="w-8 h-8 mx-auto text-[#65765D] dark:text-[#C9B282] stroke-[1.4]" />
            <h2 className="mt-4 font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Nenhum estudo publicado ainda
            </h2>
            <p className="mt-2 font-reading text-sm text-[#65765D] dark:text-[#B9B09A] max-w-md mx-auto">
              O primeiro estudo bíblico da jornada estará disponível em breve. Enquanto isso, inscreva-se gratuitamente abaixo.
            </p>
          </div>
        )}
      </section>

      {/* Recent Studies (up to 6) */}
      {recent.length > 0 && (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 border-t border-[#E5DEC9] dark:border-[#242F28]">
          <div className="flex items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                Estudos anteriores
              </h2>
            </div>
            <a
              href="/estudos"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/estudos');
              }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#293D31] dark:text-[#C9B282] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Ver biblioteca completa
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {recent.map((study) => (
              <a
                key={study.id}
                href={`/estudos/${study.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/estudos/${study.slug}`);
                }}
                className="group flex flex-col border-b border-[#E5DEC9] dark:border-[#242F28] pb-5"
              >
                <div className="rounded-md overflow-hidden border border-[#E5DEC9] dark:border-[#242F28] mb-4">
                  <EditorialImage
                    src={study.coverImageUrl}
                    alt={study.coverImageAlt || study.title}
                    aspectClass="aspect-[16/10]"
                    fallbackLabel={study.bibleReference}
                    className="group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <p className="text-xs font-sans text-[#776747] dark:text-[#C9B282]">
                  {study.bibleReference || 'Estudo bíblico'}
                  <span aria-hidden="true"> · </span>
                  {formatDatePtBr(study.publishDateSp)}
                </p>
                <h3 className="mt-1.5 font-display text-2xl font-semibold leading-snug text-[#293D31] dark:text-[#ECE7DA] group-hover:text-[#65765D] dark:group-hover:text-[#C9B282] transition-colors">
                  {study.title}
                </h3>
                <p className="mt-2 font-reading text-sm leading-relaxed text-[#252822]/80 dark:text-[#CEC8B8] line-clamp-2">
                  {study.excerpt}
                </p>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Our Journey Through the Scriptures */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 border-t border-[#E5DEC9] dark:border-[#242F28]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
              Plano editorial
            </p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Nossa jornada pelas Escrituras
            </h2>
          </div>
          <a
            href="/plano-de-leitura"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/plano-de-leitura');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#293D31] dark:text-[#C9B282] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Explorar os 66 livros
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 py-6 border-y border-[#E5DEC9] dark:border-[#242F28]">
          <div>
            <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Livro atual</p>
            <p className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              {progress?.currentBookName || 'A iniciar'}
            </p>
            {progress?.currentChapter && (
              <p className="text-xs text-[#65765D] dark:text-[#AFA38A] mt-0.5 tabular-nums">
                Capítulo {progress.currentChapter}
              </p>
            )}
          </div>
          <div>
            <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Estudos publicados</p>
            <p className="mt-1 font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] tabular-nums">
              {progress?.publishedStudiesCount ?? 0}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Capítulos estudados</p>
            <p className="mt-1 font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] tabular-nums">
              {progress?.studiedChaptersCount ?? 0}{' '}
              <span className="text-base font-sans font-normal text-[#776747] dark:text-[#AFA38A]">
                / {progress?.totalBibleChapters ?? 1189}
              </span>
            </p>
          </div>
          <div>
            <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Bíblia percorrida</p>
            <p className="mt-1 font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] tabular-nums">
              {(progress?.percentComplete ?? 0).toFixed(2).replace('.', ',')}%
            </p>
          </div>
        </div>

        <div className="mt-5 h-2 w-full rounded-full bg-[#E9E2D2] dark:bg-[#232D27] overflow-hidden" aria-label="Progresso da leitura bíblica">
          <div
            className="h-full bg-[#293D31] dark:bg-[#B49A65] transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(progress?.studiedChaptersCount ? 1 : 0, progress?.percentComplete ?? 0))}%` }}
          />
        </div>
        <p className="mt-2.5 text-xs text-[#776747] dark:text-[#AFA38A]">
          Calculado exclusivamente a partir dos capítulos únicos efetivamente publicados na jornada real (excluindo estudos demonstrativos).
        </p>
      </section>

      {/* Newsletter Section */}
      <section id="newsletter" className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-6 scroll-mt-20">
        <div className="p-6 sm:p-10 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
          <div className="text-center mb-7">
            <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
              Newsletter gratuita
            </p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              A Palavra de Deus, todos os dias na sua caixa de entrada.
            </h2>
            <p className="mt-3 font-reading text-base text-[#65765D] dark:text-[#C4BCA8]">
              Receba gratuitamente nossos estudos bíblicos diários e caminhe conosco pelas Escrituras, de domingo a domingo.
            </p>
          </div>
          <NewsletterForm source="home" />
        </div>
      </section>
    </div>
  );
}
