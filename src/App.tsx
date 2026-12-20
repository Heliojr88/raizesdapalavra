import { useCallback, useEffect, useState } from 'react';
import { PublicLayout } from './components/PublicLayout.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { StudyDetailPage } from './pages/StudyDetailPage.tsx';
import { ReadingPlanPage } from './pages/ReadingPlanPage.tsx';
import { AboutPage } from './pages/AboutPage.tsx';
import { PrivacyPage } from './pages/PrivacyPage.tsx';
import { NewsletterActionPage } from './pages/NewsletterActionPage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import type { SiteSettingsMap } from './types.ts';

function getCurrentRoute(): { pathname: string; search: string } {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export default function App() {
  const [route, setRoute] = useState(getCurrentRoute);
  const [settings, setSettings] = useState<SiteSettingsMap>({});
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('raizes_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const navigate = useCallback((to: string) => {
    const [pathWithQuery, hash] = to.split('#');
    const url = new URL(pathWithQuery || '/', window.location.origin);
    const full = `${url.pathname}${url.search}${hash ? `#${hash}` : ''}`;
    window.history.pushState({}, '', full);
    setRoute({ pathname: url.pathname, search: url.search });
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(getCurrentRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Admin portal renders its own dedicated sidebar workspace without public chrome
  if (route.pathname.startsWith('/admin')) {
    return <AdminPage onNavigate={navigate} />;
  }

  const searchParams = new URLSearchParams(route.search);
  const studyMatch = /^\/estudos\/([^/]+)\/?$/.exec(route.pathname);

  let content;
  if (route.pathname === '/' || route.pathname === '') {
    content = <HomePage onNavigate={navigate} onSettingsLoaded={setSettings} />;
  } else if (studyMatch) {
    content = (
      <StudyDetailPage
        slug={decodeURIComponent(studyMatch[1])}
        onNavigate={navigate}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  } else if (route.pathname === '/estudos' || route.pathname === '/estudos/') {
    content = (
      <LibraryPage
        onNavigate={navigate}
        initialQuery={searchParams.get('q') || ''}
      />
    );
  } else if (route.pathname.startsWith('/plano-de-leitura')) {
    content = <ReadingPlanPage onNavigate={navigate} />;
  } else if (route.pathname.startsWith('/sobre')) {
    content = <AboutPage initialSettings={settings} />;
  } else if (route.pathname.startsWith('/privacidade')) {
    content = <PrivacyPage />;
  } else if (route.pathname.startsWith('/newsletter/confirmar')) {
    content = <NewsletterActionPage mode="confirm" onNavigate={navigate} />;
  } else if (route.pathname.startsWith('/newsletter/cancelar')) {
    content = <NewsletterActionPage mode="unsubscribe" onNavigate={navigate} />;
  } else {
    content = (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Página não encontrada
        </h1>
        <p className="mt-3 font-reading text-sm text-[#65765D] dark:text-[#B9B09A]">
          O endereço acessado não existe ou foi movido.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-6 px-5 py-2.5 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
        >
          Voltar ao início
        </button>
      </div>
    );
  }

  return (
    <PublicLayout
      currentPath={route.pathname}
      onNavigate={navigate}
      theme={theme}
      onToggleTheme={toggleTheme}
      settings={settings}
    >
      {content}
    </PublicLayout>
  );
}
