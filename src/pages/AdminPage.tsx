import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BookOpen,
  Calendar,
  FileEdit,
  FileText,
  Image,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  Menu,
  PenSquare,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase.ts';
import { StudyEditor } from '../components/admin/StudyEditor.tsx';
import {
  AdminCalendarView,
  AdminDashboardView,
  AdminMediaView,
  AdminNewslettersView,
  AdminSettingsView,
  AdminStudiesView,
  AdminSubscribersView,
} from '../components/admin/AdminSubViews.tsx';
import { ReadingPlanPage } from './ReadingPlanPage.tsx';

type Section =
  | 'dashboard'
  | 'estudos'
  | 'novo'
  | 'rascunhos'
  | 'lixeira'
  | 'calendario'
  | 'plano'
  | 'midia'
  | 'assinantes'
  | 'newsletters'
  | 'configuracoes';

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

export function AdminPage({ onNavigate }: AdminPageProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminProfile, setAdminProfile] = useState<{ email: string; name: string; role: string } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<Section>('dashboard');
  const [editingStudyId, setEditingStudyId] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    const isError = /falha|erro|inválid|não foi possível|não permitido|não autenticado|expirad|rejeitou|descartad/i.test(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), isError ? 8000 : 4500);
  };

  useEffect(() => {
    document.title = 'Painel Administrativo | Raízes na Palavra';
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAdminProfile(null);
      setAuthError(null);
      if (u) {
        try {
          const res = await authFetch('/api/admin/me');
          const json = await res.json();
          if (!res.ok) {
            setAuthError(json.error || 'Acesso negado.');
          } else {
            setAdminProfile(json.admin);
          }
        } catch {
          setAuthError('Não foi possível validar sua sessão administrativa.');
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const handleLogin = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login cancelado ou falhou.');
    } finally {
      setSigningIn(false);
    }
  };

  const navItems: Array<{ id: Section; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'estudos', label: 'Estudos bíblicos', icon: FileText },
    { id: 'novo', label: 'Novo estudo', icon: PenSquare },
    { id: 'rascunhos', label: 'Rascunhos', icon: FileEdit },
    { id: 'lixeira', label: 'Lixeira', icon: Trash2 },
    { id: 'calendario', label: 'Calendário editorial', icon: Calendar },
    { id: 'plano', label: 'Plano de leitura', icon: BookOpen },
    { id: 'midia', label: 'Biblioteca de mídia', icon: Image },
    { id: 'assinantes', label: 'Assinantes', icon: Users },
    { id: 'newsletters', label: 'Newsletters', icon: Mail },
    ...(adminProfile?.role === 'owner'
      ? [{ id: 'configuracoes' as Section, label: 'Configurações', icon: Settings }]
      : []),
  ];

  const openSection = (sec: Section) => {
    setSection(sec);
    if (sec === 'novo') setEditingStudyId(null);
    setSidebarOpen(false);
  };

  const openEditStudy = (id: number) => {
    setEditingStudyId(id);
    setSection('novo');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F0] dark:bg-[#141916]">
        <Loader2 className="w-6 h-6 animate-spin text-[#293D31] dark:text-[#C9B282]" />
      </div>
    );
  }

  // Protected Login Screen (no public admin signup!)
  if (!user || !adminProfile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F0] dark:bg-[#141916] px-4">
        <div className="w-full max-w-md p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] text-center space-y-5">
          <div className="inline-flex items-center gap-2 text-[#293D31] dark:text-[#ECE7DA]">
            <BookOpen className="w-6 h-6 stroke-[1.6]" />
            <span className="font-display text-3xl font-semibold">Raízes na Palavra</span>
          </div>
          <p className="text-xs uppercase tracking-[0.14em] text-[#776747] dark:text-[#C9B282]">
            Painel administrativo
          </p>
          <p className="font-reading text-sm text-[#65765D] dark:text-[#C4BCA8]">
            Acesso restrito a administradores autorizados. Não há cadastro público nesta área.
          </p>

          {authError && (
            <div className="p-3 rounded-md bg-[#FDECEC] dark:bg-[#3A1E1E] text-xs text-[#9B2C2C] dark:text-[#F4A6A6]" role="alert">
              {authError}
            </div>
          )}

          {!user ? (
            <button
              type="button"
              disabled={signingIn}
              onClick={handleLogin}
              className="w-full py-3 px-4 rounded-md bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] text-sm font-medium cursor-pointer"
            >
              {signingIn ? 'Entrando...' : 'Entrar com conta Google'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => logOut()}
              className="w-full py-2.5 px-4 rounded-md border border-[#DFD7C4] text-sm cursor-pointer"
            >
              Sair desta conta ({user.email})
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="text-xs text-[#776747] underline underline-offset-4 cursor-pointer"
          >
            Voltar ao site público
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#FAF7F0] dark:bg-[#141916] text-[#252822] dark:text-[#ECE7DA]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-[#E5DEC9] dark:border-[#242F28] bg-[#F3EEE2] dark:bg-[#101512] p-4">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="inline-flex items-center gap-2 px-2 py-2 mb-6 text-[#293D31] dark:text-[#ECE7DA]"
        >
          <BookOpen className="w-5 h-5 stroke-[1.6]" />
          <span className="font-display text-2xl font-semibold">Raízes na Palavra</span>
        </a>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B]'
                    : 'text-[#65765D] dark:text-[#B9B09A] hover:bg-[#E7E0CF] dark:hover:bg-[#1B241E] hover:text-[#293D31] dark:hover:text-[#FAF7F0]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-[#DFD7C4] dark:border-[#242F28] space-y-2">
          <div className="px-2">
            <p className="text-xs font-medium truncate">{adminProfile.name}</p>
            <p className="text-[11px] text-[#776747] truncate">{adminProfile.email}</p>
          </div>
          <button
            type="button"
            onClick={() => logOut()}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[#776747] hover:text-[#9B2C2C] cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Sair
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/45 flex">
          <div className="w-64 bg-[#F3EEE2] dark:bg-[#101512] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <span className="font-display text-2xl font-semibold">Administração</span>
              <button type="button" onClick={() => setSidebarOpen(false)} className="p-1"><X className="w-5 h-5" /></button>
            </div>
            <nav className="flex-1 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openSection(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md ${
                      section === item.id ? 'bg-[#293D31] text-[#FAF7F0]' : 'text-[#65765D]'
                    }`}
                  >
                    <Icon className="w-4 h-4" /> {item.label}
                  </button>
                );
              })}
            </nav>
            <button type="button" onClick={() => logOut()} className="flex items-center gap-2 px-3 py-2 text-xs text-[#9B2C2C]">
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden h-14 px-4 border-b border-[#E5DEC9] dark:border-[#242F28] flex items-center justify-between bg-[#FAF7F0] dark:bg-[#141916]">
          <button type="button" onClick={() => setSidebarOpen(true)} className="p-1.5"><Menu className="w-5 h-5" /></button>
          <span className="font-display text-xl font-semibold">Raízes · Admin</span>
          <a href="/" onClick={(e) => { e.preventDefault(); onNavigate('/'); }} className="text-xs text-[#65765D]">Site</a>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {section === 'dashboard' && (
            <AdminDashboardView
              onEditStudy={openEditStudy}
              onNewStudy={() => openSection('novo')}
              onGoSection={(sec) => openSection(sec as Section)}
            />
          )}
          {section === 'estudos' && (
            <AdminStudiesView mode="all" onEdit={openEditStudy} onNew={() => openSection('novo')} onNotify={notify} />
          )}
          {section === 'rascunhos' && (
            <AdminStudiesView mode="drafts" onEdit={openEditStudy} onNew={() => openSection('novo')} onNotify={notify} />
          )}
          {section === 'lixeira' && (
            <AdminStudiesView mode="trash" onEdit={openEditStudy} onNew={() => openSection('novo')} onNotify={notify} />
          )}
          {section === 'novo' && (
            <StudyEditor
              studyId={editingStudyId}
              onBack={() => openSection('estudos')}
              onSaved={(id) => setEditingStudyId(id)}
              onNotify={notify}
            />
          )}
          {section === 'calendario' && (
            <AdminCalendarView onEdit={openEditStudy} onNotify={notify} />
          )}
          {section === 'plano' && (
            <ReadingPlanPage onNavigate={onNavigate} />
          )}
          {section === 'midia' && <AdminMediaView onNotify={notify} />}
          {section === 'assinantes' && <AdminSubscribersView onNotify={notify} />}
          {section === 'newsletters' && <AdminNewslettersView onNotify={notify} />}
          {section === 'configuracoes' && <AdminSettingsView onNotify={notify} />}
        </main>
      </div>

      {/* Subtle Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] text-xs font-medium shadow-md">
          {toast}
        </div>
      )}
    </div>
  );
}
