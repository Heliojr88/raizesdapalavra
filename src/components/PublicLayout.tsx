import { useState, type ReactNode, type FormEvent } from 'react';
import { BookOpen, Menu, Moon, Search, Sun, X } from 'lucide-react';
import type { SiteSettingsMap } from '../types.ts';

interface PublicLayoutProps {
  children: ReactNode;
  currentPath: string;
  onNavigate: (path: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  settings?: SiteSettingsMap;
}

export function PublicLayout({
  children,
  currentPath,
  onNavigate,
  theme,
  onToggleTheme,
  settings,
}: PublicLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const navItems = [
    { label: 'Início', path: '/' },
    { label: 'Estudos', path: '/estudos' },
    { label: 'Plano de leitura', path: '/plano-de-leitura' },
    { label: 'Sobre', path: '/sobre' },
  ];

  const handleNavClick = (path: string) => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    onNavigate(q ? `/estudos?q=${encodeURIComponent(q)}` : '/estudos');
  };

  const handleSubscribeCta = () => {
    setMobileMenuOpen(false);
    if (currentPath === '/') {
      const el = document.getElementById('newsletter');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    onNavigate('/#newsletter');
    setTimeout(() => {
      document.getElementById('newsletter')?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  };

  const solas =
    settings?.solas_text ||
    'Sola Scriptura • Sola Fide • Sola Gratia • Solus Christus • Soli Deo Gloria';

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F0] dark:bg-[#141916] text-[#252822] dark:text-[#ECE7DA] transition-colors">
      {/* Clean 3-zone Top Bar */}
      <header className="no-print sticky top-0 z-40 bg-[#FAF7F0]/95 dark:bg-[#141916]/95 backdrop-blur border-b border-[#E5DEC9] dark:border-[#242F28]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand mark (single line) */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNavClick('/');
            }}
            className="inline-flex items-center gap-2.5 text-[#293D31] dark:text-[#ECE7DA] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B49A65]"
          >
            <BookOpen className="w-5 h-5 stroke-[1.6] text-[#293D31] dark:text-[#C9B282]" />
            <span className="font-display text-2xl font-semibold tracking-tight leading-none">
              {settings?.site_name || 'Raízes na Palavra'}
            </span>
          </a>

          {/* Zone 2: Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Navegação principal">
            {navItems.map((item) => {
              const active =
                item.path === '/' ? currentPath === '/' : currentPath.startsWith(item.path);
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    handleNavClick(item.path);
                  }}
                  className={`text-sm font-sans whitespace-nowrap shrink-0 transition-colors border-b py-1 ${
                    active
                      ? 'text-[#293D31] dark:text-[#FAF7F0] font-medium border-[#B49A65]'
                      : 'text-[#65765D] dark:text-[#B9B09A] border-transparent hover:text-[#293D31] dark:hover:text-[#FAF7F0]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action + compact mobile toggle */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Pesquisar estudos"
              className="p-2 text-[#65765D] dark:text-[#B9B09A] hover:text-[#293D31] dark:hover:text-[#FAF7F0] transition-colors cursor-pointer rounded-md"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSubscribeCta}
              className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] dark:hover:bg-[#C9B282] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Assinar gratuitamente
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              className="md:hidden p-2 text-[#293D31] dark:text-[#ECE7DA] cursor-pointer rounded-md"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Collapsible Search Drawer */}
        {searchOpen && (
          <div className="border-t border-[#E5DEC9] dark:border-[#242F28] bg-[#F5F1E6] dark:bg-[#19201C]">
            <form
              onSubmit={handleSearchSubmit}
              className="max-w-3xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-3"
            >
              <Search className="w-4 h-4 text-[#776747] dark:text-[#B49A65] shrink-0" />
              <input
                type="search"
                autoFocus
                placeholder="Buscar por livro, capítulo, tema ou palavra-chave..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="flex-1 bg-transparent text-sm text-[#252822] dark:text-[#ECE7DA] placeholder:text-[#8E846E] focus:outline-none"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-medium bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                Buscar
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Fechar busca"
                className="p-1 text-[#776747] dark:text-[#B9B09A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Responsive Mobile Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E5DEC9] dark:border-[#242F28] bg-[#FAF7F0] dark:bg-[#141916] px-4 py-4 space-y-2">
            {navItems.map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNavClick(item.path);
                }}
                className="block py-2.5 px-2 text-base font-medium text-[#293D31] dark:text-[#ECE7DA] border-b border-[#EDE7D9] dark:border-[#222C26]"
              >
                {item.label}
              </a>
            ))}
            <div className="pt-3 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleSubscribeCta}
                className="flex-1 py-2.5 px-4 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
              >
                Assinar gratuitamente
              </button>
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label="Alternar tema"
                className="p-2.5 rounded-md border border-[#DFD7C4] dark:border-[#2E3A33] text-[#293D31] dark:text-[#ECE7DA] cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Reverent Editorial Footer */}
      <footer className="no-print border-t border-[#E2DAC8] dark:border-[#242F28] bg-[#F3EEE2] dark:bg-[#101512] mt-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 text-center">
          <div className="inline-flex items-center gap-2 text-[#293D31] dark:text-[#ECE7DA] mb-3">
            <BookOpen className="w-4 h-4 stroke-[1.6] text-[#65765D] dark:text-[#C9B282]" />
            <span className="font-display text-xl font-semibold">
              {settings?.site_name || 'Raízes na Palavra'}
            </span>
          </div>
          <p className="font-display italic text-base text-[#776747] dark:text-[#C9B282] tracking-wide">
            {solas}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[#65765D] dark:text-[#B9B09A]">
            <a href="/estudos" onClick={(e) => { e.preventDefault(); handleNavClick('/estudos'); }} className="hover:text-[#293D31] dark:hover:text-[#FAF7F0]">
              Biblioteca de estudos
            </a>
            <a href="/plano-de-leitura" onClick={(e) => { e.preventDefault(); handleNavClick('/plano-de-leitura'); }} className="hover:text-[#293D31] dark:hover:text-[#FAF7F0]">
              Plano de leitura
            </a>
            <a href="/sobre" onClick={(e) => { e.preventDefault(); handleNavClick('/sobre'); }} className="hover:text-[#293D31] dark:hover:text-[#FAF7F0]">
              Sobre o projeto
            </a>
            <a href="/privacidade" onClick={(e) => { e.preventDefault(); handleNavClick('/privacidade'); }} className="hover:text-[#293D31] dark:hover:text-[#FAF7F0]">
              Política de privacidade
            </a>
            <button type="button" onClick={handleSubscribeCta} className="hover:text-[#293D31] dark:hover:text-[#FAF7F0] cursor-pointer">
              Assinar newsletter
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-[#293D31] dark:hover:text-[#FAF7F0] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
            </button>
          </div>

          <p className="mt-6 text-xs text-[#776747]/80 dark:text-[#8E846E]">
            Para a glória de Deus. Tradução de referência: {settings?.reference_translation || 'Nova Almeida Atualizada (NAA)'}.
          </p>
          <p className="mt-2">
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick('/admin');
              }}
              className="text-[11px] text-[#8E846E]/80 hover:text-[#293D31] dark:hover:text-[#C9B282]"
            >
              Área editorial
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
