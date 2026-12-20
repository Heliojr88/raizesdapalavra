import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { EditorialImage } from '../components/EditorialImage.tsx';
import { formatDatePtBr } from '../lib/format.ts';
import type { BibleBook, CategoryItem, StudySummary, TagItem } from '../types.ts';

interface LibraryPageProps {
  onNavigate: (path: string) => void;
  initialQuery?: string;
}

export function LibraryPage({ onNavigate, initialQuery = '' }: LibraryPageProps) {
  const [books, setBooks] = useState<BibleBook[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [items, setItems] = useState<StudySummary[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);

  const [q, setQ] = useState(initialQuery);
  const [testament, setTestament] = useState('');
  const [book, setBook] = useState('');
  const [chapter, setChapter] = useState('');
  const [tag, setTag] = useState('');
  const [category, setCategory] = useState('');
  const [studyNumber, setStudyNumber] = useState('');
  const [date, setDate] = useState('');
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    setQ(initialQuery);
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    fetch('/api/public/books')
      .then((r) => r.json())
      .then((d) => {
        setBooks(d.books || []);
        setCategories(d.categories || []);
        setTags(d.tags || []);
      })
      .catch(() => undefined);
  }, []);

  const loadStudies = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (testament) params.set('testament', testament);
    if (book) params.set('book', book);
    if (chapter.trim()) params.set('chapter', chapter.trim());
    if (tag) params.set('tag', tag);
    if (category) params.set('category', category);
    if (studyNumber.trim()) params.set('studyNumber', studyNumber.trim());
    if (date) params.set('date', date);
    params.set('sort', sort);
    params.set('page', String(page));
    params.set('pageSize', '9');

    try {
      const res = await fetch(`/api/public/studies?${params.toString()}`);
      const json = await res.json();
      setItems(json.items || []);
      setTotal(json.total || 0);
      setTotalPages(json.totalPages || 0);
    } catch {
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [q, testament, book, chapter, tag, category, studyNumber, date, sort, page]);

  useEffect(() => {
    loadStudies();
  }, [loadStudies]);

  const clearFilters = () => {
    setQ('');
    setTestament('');
    setBook('');
    setChapter('');
    setTag('');
    setCategory('');
    setStudyNumber('');
    setDate('');
    setSort('desc');
    setPage(1);
  };

  const hasActiveFilters = Boolean(q || testament || book || chapter || tag || category || studyNumber || date);
  const filteredBooks = testament ? books.filter((b) => b.testament === testament) : books;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="max-w-2xl mb-10">
        <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
          Acervo público
        </p>
        <h1 className="mt-2 font-display text-4xl sm:text-5xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Biblioteca de estudos bíblicos
        </h1>
        <p className="mt-3 font-reading text-base text-[#65765D] dark:text-[#C4BCA8]">
          Pesquise todos os estudos publicados por palavra-chave, livro, capítulo, testamento, tema, número ou data.
        </p>
      </div>

      {/* Search & Primary Filter Bar */}
      <div className="pb-6 mb-8 border-b border-[#E5DEC9] dark:border-[#242F28] space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#776747] dark:text-[#B9B09A]" />
            <input
              type="search"
              placeholder="Buscar por título, versículo ou palavra-chave..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA] placeholder:text-[#9A907A] focus:outline-none focus:ring-2 focus:ring-[#B49A65]/50"
            />
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-md bg-[#EFE9DA] dark:bg-[#1D2620]">
              {[
                { label: 'Todos', val: '' },
                { label: 'Antigo', val: 'AT' },
                { label: 'Novo', val: 'NT' },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setTestament(opt.val);
                    setBook('');
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    testament === opt.val
                      ? 'bg-[#FFFFFF] dark:bg-[#293D31] text-[#293D31] dark:text-[#FAF7F0] shadow-sm'
                      : 'text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#293D31] dark:text-[#ECE7DA] hover:bg-[#F5F1E6] dark:hover:bg-[#222C26] cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filtros
            </button>
          </div>
        </div>

        {/* Extended Filters */}
        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
            <select
              value={book}
              onChange={(e) => {
                setBook(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            >
              <option value="">Todos os livros</option>
              {filteredBooks.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={1}
              max={150}
              placeholder="Capítulo"
              value={chapter}
              onChange={(e) => {
                setChapter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            />

            <select
              value={tag}
              onChange={(e) => {
                setTag(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            >
              <option value="">Todos os temas</option>
              {tags.map((t) => (
                <option key={t.id} value={t.slug}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            >
              <option value="">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={1}
              placeholder="Número do estudo"
              value={studyNumber}
              onChange={(e) => {
                setStudyNumber(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            />

            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#19211C] text-[#252822] dark:text-[#ECE7DA]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#776747] dark:text-[#B9B09A]">
          <div className="flex items-center gap-3">
            <span className="tabular-nums">
              {total} {total === 1 ? 'estudo encontrado' : 'estudos encontrados'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-[#293D31] dark:text-[#C9B282] underline underline-offset-4 cursor-pointer"
              >
                <X className="w-3 h-3" />
                Limpar filtros
              </button>
            )}
          </div>
          <label className="inline-flex items-center gap-2">
            <span>Ordenar:</span>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as 'desc' | 'asc');
                setPage(1);
              }}
              className="bg-transparent font-medium text-[#293D31] dark:text-[#ECE7DA] focus:outline-none cursor-pointer"
            >
              <option value="desc">Mais recentes</option>
              <option value="asc">Mais antigos</option>
            </select>
          </label>
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {[1, 2, 3].map((n) => (
            <div key={n} className="space-y-3 animate-pulse">
              <div className="aspect-[16/10] bg-[#EDE7D9] dark:bg-[#1E2722] rounded-md" />
              <div className="h-3 w-32 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
              <div className="h-7 w-4/5 bg-[#EDE7D9] dark:bg-[#1E2722] rounded" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 px-6 text-center rounded-md border border-[#E5DEC9] dark:border-[#242F28] bg-[#FFFFFF] dark:bg-[#19211C]">
          <BookOpen className="w-8 h-8 mx-auto text-[#65765D] dark:text-[#C9B282] stroke-[1.4]" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            Nenhum estudo encontrado
          </h2>
          <p className="mt-2 font-reading text-sm text-[#65765D] dark:text-[#B9B09A]">
            Tente ajustar os termos de busca ou remover alguns filtros para ver todos os estudos disponíveis.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 px-5 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
            >
              Mostrar todos os estudos
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
          {items.map((study) => (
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
                {study.studyNumber ? `Estudo nº ${study.studyNumber} · ` : ''}
                {study.bibleReference || 'Estudo bíblico'}
                {study.isDemo ? ' · Exemplo' : ''}
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-semibold leading-snug text-[#293D31] dark:text-[#ECE7DA] group-hover:text-[#65765D] dark:group-hover:text-[#C9B282] transition-colors">
                {study.title}
              </h2>
              <p className="mt-2 font-reading text-sm leading-relaxed text-[#252822]/80 dark:text-[#CEC8B8] line-clamp-3">
                {study.excerpt}
              </p>
              <p className="mt-auto pt-3 text-xs text-[#776747] dark:text-[#AFA38A]">
                {formatDatePtBr(study.publishDateSp)} · {study.readingTimeMinutes} min
              </p>
            </a>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-12 flex items-center justify-center gap-4">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-4 py-2 text-xs font-medium rounded-md border border-[#D8CEB6] dark:border-[#344037] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Anterior
          </button>
          <span className="text-xs text-[#776747] dark:text-[#B9B09A] tabular-nums">
            Página {page} de {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 px-4 py-2 text-xs font-medium rounded-md border border-[#D8CEB6] dark:border-[#344037] disabled:opacity-40 cursor-pointer"
          >
            Próxima
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
