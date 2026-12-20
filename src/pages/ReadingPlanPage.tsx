import { useEffect, useState } from 'react';
import type { BibleBookPlanItem, JourneyProgress } from '../types.ts';

interface ReadingPlanPageProps {
  onNavigate: (path: string) => void;
}

export function ReadingPlanPage({ onNavigate }: ReadingPlanPageProps) {
  const [books, setBooks] = useState<BibleBookPlanItem[]>([]);
  const [progress, setProgress] = useState<JourneyProgress | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'AT' | 'NT'>('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/public/reading-plan')
      .then((r) => r.json())
      .then((d) => {
        setBooks(d.books || []);
        setProgress(d.progress || null);
      })
      .finally(() => setLoading(false));
  }, []);

  const otBooks = books.filter((b) => b.testament === 'AT');
  const ntBooks = books.filter((b) => b.testament === 'NT');

  const renderGroup = (title: string, subtitle: string, groupBooks: BibleBookPlanItem[]) => (
    <section className="mb-14">
      <div className="mb-6 pb-3 border-b border-[#E5DEC9] dark:border-[#242F28]">
        <h2 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          {title}
        </h2>
        <p className="text-xs text-[#776747] dark:text-[#B9B09A] mt-1">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {groupBooks.map((book) => {
          const studiedSet = new Set(book.studiedChapters);
          return (
            <div
              key={book.id}
              className={`p-5 rounded-md border bg-[#FFFFFF] dark:bg-[#19211C] ${
                book.isCurrentBook
                  ? 'border-[#B49A65]'
                  : 'border-[#E5DEC9] dark:border-[#242F28]'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h3 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
                  {book.name}
                </h3>
                <span className="text-xs text-[#776747] dark:text-[#B9B09A] tabular-nums shrink-0">
                  {book.studiedChapters.length}/{book.chaptersCount}
                </span>
              </div>
              {book.isCurrentBook && (
                <p className="text-[11px] uppercase tracking-wider text-[#B49A65] font-medium mb-2.5">
                  Livro atual da jornada
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: book.chaptersCount }, (_, idx) => {
                  const num = idx + 1;
                  const link = book.chapterLinks[num];
                  const isStudied = studiedSet.has(num);
                  if (isStudied && link) {
                    return (
                      <a
                        key={num}
                        href={`/estudos/${link.slug}`}
                        title={`${book.name} ${num} — ${link.title}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/estudos/${link.slug}`);
                        }}
                        className="w-7 h-7 inline-flex items-center justify-center rounded text-[11px] font-medium tabular-nums bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] transition-colors"
                      >
                        {num}
                      </a>
                    );
                  }
                  return (
                    <span
                      key={num}
                      className="w-7 h-7 inline-flex items-center justify-center rounded text-[11px] tabular-nums bg-[#F3EEE2] dark:bg-[#222B26] text-[#776747]/70 dark:text-[#8E846E]"
                    >
                      {num}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="max-w-2xl mb-10">
        <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
          Cânon protestante
        </p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Plano de leitura bíblica
        </h1>
        <p className="mt-3 font-reading text-base text-[#65765D] dark:text-[#C4BCA8]">
          Acompanhe o progresso editorial coletivo do projeto pelos 66 livros das Escrituras. Cada capítulo destacado leva diretamente ao estudo correspondente.
        </p>
      </div>

      {/* Global progress summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 py-6 mb-8 border-y border-[#E5DEC9] dark:border-[#242F28]">
        <div>
          <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Livro atual</p>
          <p className="mt-1 font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            {progress?.currentBookName || 'A iniciar'}
          </p>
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
            {progress?.studiedChaptersCount ?? 0} / {progress?.totalBibleChapters ?? 1189}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#776747] dark:text-[#B9B09A]">Progresso total</p>
          <p className="mt-1 font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] tabular-nums">
            {(progress?.percentComplete ?? 0).toFixed(2).replace('.', ',')}%
          </p>
        </div>
      </div>

      {/* Legend & Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-10">
        <div className="inline-flex p-1 rounded-md bg-[#EFE9DA] dark:bg-[#1D2620]">
          {[
            { label: 'Todos (66)', val: 'ALL' as const },
            { label: 'Antigo Testamento (39)', val: 'AT' as const },
            { label: 'Novo Testamento (27)', val: 'NT' as const },
          ].map((tab) => (
            <button
              key={tab.val}
              type="button"
              onClick={() => setFilter(tab.val)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.val
                  ? 'bg-[#FFFFFF] dark:bg-[#293D31] text-[#293D31] dark:text-[#FAF7F0] shadow-sm'
                  : 'text-[#65765D] dark:text-[#B9B09A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs text-[#776747] dark:text-[#B9B09A]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-[#293D31] dark:bg-[#B49A65]" />
            Capítulo estudado
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-[#F3EEE2] dark:bg-[#222B26] border border-[#E5DEC9] dark:border-[#344037]" />
            Ainda não estudado
          </span>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-44 rounded-md bg-[#EDE7D9] dark:bg-[#1E2722]" />
          ))}
        </div>
      ) : (
        <>
          {(filter === 'ALL' || filter === 'AT') &&
            renderGroup('Antigo Testamento', '39 livros · 929 capítulos', otBooks)}
          {(filter === 'ALL' || filter === 'NT') &&
            renderGroup('Novo Testamento', '27 livros · 260 capítulos', ntBooks)}
        </>
      )}
    </div>
  );
}
