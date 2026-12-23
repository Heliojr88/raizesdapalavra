import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatDateShortPtBr, formatDateTimePtBr, getTodaySaoPaulo } from '../../lib/format.ts';

interface NotifyProps {
  onNotify: (msg: string) => void;
}

/* ==================== DASHBOARD ==================== */
export function AdminDashboardView({
  onEditStudy,
  onNewStudy,
}: {
  onEditStudy: (id: number) => void;
  onNewStudy: () => void;
  onGoSection?: (sec: string) => void;
}) {
  const [data, setData] = useState<{
    metrics: Record<string, number>;
    topStudies: Array<{ id: number; title: string; slug: string; bibleReference: string; viewCount: number; isDemo: boolean }>;
    upcomingScheduled: Array<{ id: number; title: string; bibleReference: string; scheduledForUtc: string; sendNewsletterOnPublish: boolean }>;
    recentNewsletters: Array<{ id: number; subject: string; status: string; sentAt: string | null; isTest: boolean; deliveredCount: number; bouncedCount: number }>;
    integrations: {
      gcs: { configured: boolean; bucketName: string | null };
      resend: { configured: boolean; hasSegmentId: boolean; hasWebhookSecret: boolean };
      schedulerConfigured: boolean;
    };
  } | null>(null);

  useEffect(() => {
    authFetch('/api/admin/dashboard')
      .then((r) => r.json())
      .then(setData)
      .catch(() => undefined);
  }, []);

  if (!data) {
    return <div className="py-12 text-sm text-[#776747]">Carregando métricas reais...</div>;
  }

  const m = data.metrics;
  const kpis = [
    { label: 'Estudos publicados', value: m.publishedStudies },
    { label: 'Rascunhos', value: m.draftStudies },
    { label: 'Agendados', value: m.scheduledStudies },
    { label: 'Assinantes ativos', value: m.activeSubscribers },
    { label: 'Novos (30 dias)', value: m.newSubscribers30d },
    { label: 'Visualizações reais', value: m.totalViews },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            Visão geral editorial
          </h1>
          <p className="text-xs text-[#776747] dark:text-[#AFA38A] mt-1">
            Métricas reais extraídas diretamente do PostgreSQL.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewStudy}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo estudo
        </button>
      </div>

      {/* Real KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-5 border-y border-[#E5DEC9] dark:border-[#242F28]">
        {kpis.map((k) => (
          <div key={k.label}>
            <p className="text-[11px] text-[#776747] dark:text-[#B9B09A]">{k.label}</p>
            <p className="mt-1 font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA] tabular-nums">
              {k.value ?? 0}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Top Studies */}
        <section>
          <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-3">
            Estudos mais acessados
          </h2>
          <div className="border-t border-[#E5DEC9] dark:border-[#242F28] divide-y divide-[#EDE7D9] dark:divide-[#222C26]">
            {data.topStudies.length === 0 && <p className="py-4 text-xs text-[#776747]">Nenhum estudo publicado.</p>}
            {data.topStudies.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onEditStudy(s.id)}
                  className="text-left hover:underline cursor-pointer"
                >
                  <p className="text-sm font-medium text-[#293D31] dark:text-[#ECE7DA]">
                    {s.title}
                    {s.isDemo ? ' (Exemplo)' : ''}
                  </p>
                  <p className="text-xs text-[#776747]">{s.bibleReference}</p>
                </button>
                <span className="text-xs font-medium text-[#65765D] tabular-nums shrink-0">
                  {s.viewCount} views
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Upcoming Scheduled */}
        <section>
          <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-3">
            Próximos conteúdos agendados
          </h2>
          <div className="border-t border-[#E5DEC9] dark:border-[#242F28] divide-y divide-[#EDE7D9] dark:divide-[#222C26]">
            {data.upcomingScheduled.length === 0 && (
              <p className="py-4 text-xs text-[#776747]">Nenhum estudo agendado no momento.</p>
            )}
            {data.upcomingScheduled.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                <button type="button" onClick={() => onEditStudy(s.id)} className="text-left hover:underline cursor-pointer">
                  <p className="text-sm font-medium text-[#293D31] dark:text-[#ECE7DA]">{s.title}</p>
                  <p className="text-xs text-[#776747]">{s.bibleReference}</p>
                </button>
                <span className="text-xs text-[#65765D] tabular-nums shrink-0">
                  {formatDateTimePtBr(s.scheduledForUtc)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Newsletters */}
      <section>
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-3">
          Histórico recente de newsletters
        </h2>
        <div className="overflow-x-auto border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
          <table className="w-full text-xs">
            <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747] dark:text-[#C9B282]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Assunto</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-right px-4 py-2.5 font-medium">Entregas</th>
                <th className="text-right px-4 py-2.5 font-medium">Rejeições</th>
                <th className="text-right px-4 py-2.5 font-medium">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
              {data.recentNewsletters.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-[#776747]">Nenhum disparo registrado ainda.</td></tr>
              )}
              {data.recentNewsletters.map((n) => (
                <tr key={n.id}>
                  <td className="px-4 py-2.5 font-medium text-[#293D31] dark:text-[#ECE7DA]">{n.subject}</td>
                  <td className="px-4 py-2.5 capitalize">{n.status}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{n.deliveredCount}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{n.bouncedCount}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{n.sentAt ? formatDateTimePtBr(n.sentAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/* ==================== STUDIES LIST & TRASH ==================== */
export function AdminStudiesView({
  mode,
  onEdit,
  onNew,
  onNotify,
}: {
  mode: 'all' | 'drafts' | 'trash';
  onEdit: (id: number) => void;
  onNew: () => void;
  onNotify: (msg: string) => void;
}) {
  const [items, setItems] = useState<Array<{
    id: number;
    title: string;
    slug: string;
    bibleReference: string;
    status: string;
    isDemo: boolean;
    publishDateSp: string;
    viewCount: number;
    newsletterStatus: string | null;
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<{ id: number; title: string; permanent: boolean } | null>(null);

  const load = async () => {
    setLoading(true);
    const qs = mode === 'trash' ? '?trash=true' : mode === 'drafts' ? '?status=rascunho' : '';
    const res = await authFetch(`/api/admin/studies${qs}`);
    const json = await res.json();
    setItems(json.items || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const handleDuplicate = async (id: number) => {
    const res = await authFetch(`/api/admin/studies/${id}/duplicate`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      onNotify('Estudo duplicado como rascunho.');
      load();
    } else {
      onNotify(json.error || 'Não foi possível duplicar o estudo.');
    }
  };

  const handleRestore = async (id: number) => {
    const res = await authFetch(`/api/admin/studies/${id}/restore`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      onNotify('Estudo restaurado da lixeira.');
      load();
    } else {
      onNotify(json.error || 'Não foi possível restaurar o estudo.');
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    const qs = confirmDelete.permanent ? '?permanent=true' : '';
    const res = await authFetch(`/api/admin/studies/${confirmDelete.id}${qs}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    setConfirmDelete(null);
    if (res.ok) {
      onNotify(confirmDelete.permanent ? 'Estudo excluído definitivamente.' : 'Estudo movido para a lixeira.');
      load();
    } else {
      onNotify(json.error || 'Não foi possível excluir o estudo.');
    }
  };

  const handleExport = async (id: number, slug: string, fmt: 'md' | 'json') => {
    const res = await authFetch(`/api/admin/studies/${id}/export/${fmt}`);
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      onNotify(json.error || 'Não foi possível exportar o estudo.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const title = mode === 'trash' ? 'Lixeira' : mode === 'drafts' ? 'Rascunhos' : 'Estudos bíblicos';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">{title}</h1>
        {mode !== 'trash' && (
          <button
            type="button"
            onClick={onNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo estudo
          </button>
        )}
      </div>

      <div className="overflow-x-auto border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
        <table className="w-full text-xs">
          <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747] dark:text-[#C9B282]">
            <tr>
              <th className="text-left px-4 py-3 font-medium">Título</th>
              <th className="text-left px-4 py-3 font-medium">Referência</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-left px-4 py-3 font-medium">Data</th>
              <th className="text-right px-4 py-3 font-medium">Views</th>
              <th className="text-right px-4 py-3 font-medium">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
            {loading && <tr><td colSpan={6} className="px-4 py-6 text-center text-[#776747]">Carregando...</td></tr>}
            {!loading && items.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[#776747]">Nenhum registro encontrado.</td></tr>
            )}
            {items.map((s) => (
              <tr key={s.id} className="hover:bg-[#FAF7F0]/60 dark:hover:bg-[#1F2823]/50">
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onEdit(s.id)}
                    className="font-medium text-[#293D31] dark:text-[#ECE7DA] hover:underline text-left cursor-pointer"
                  >
                    {s.title}
                  </button>
                  {s.isDemo && (
                    <span className="ml-2 text-[10px] uppercase tracking-wider text-[#B49A65]">Exemplo</span>
                  )}
                </td>
                <td className="px-4 py-3 text-[#65765D] dark:text-[#C4BCA8]">{s.bibleReference || '—'}</td>
                <td className="px-4 py-3 capitalize">{s.status}{s.newsletterStatus === 'enviado' ? ' · NL enviada' : ''}</td>
                <td className="px-4 py-3 tabular-nums">{formatDateShortPtBr(s.publishDateSp)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{s.viewCount}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-2">
                    {mode === 'trash' ? (
                      <>
                        <button type="button" onClick={() => handleRestore(s.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer">
                          <RotateCcw className="w-3 h-3" /> Restaurar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ id: s.id, title: s.title, permanent: true })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#9B2C2C] text-[#9B2C2C] cursor-pointer"
                        >
                          Excluir definitivo
                        </button>
                      </>
                    ) : (
                      <>
                        {s.status === 'publicado' && (
                          <a href={`/estudos/${s.slug}`} target="_blank" rel="noopener noreferrer" title="Abrir página" className="p-1 text-[#65765D] hover:text-[#293D31]">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button type="button" onClick={() => handleDuplicate(s.id)} title="Duplicar" className="p-1 text-[#65765D] hover:text-[#293D31] cursor-pointer">
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => handleExport(s.id, s.slug, 'md')} title="Exportar Markdown" className="px-1.5 py-0.5 border rounded text-[10px] cursor-pointer">MD</button>
                        <button type="button" onClick={() => handleExport(s.id, s.slug, 'json')} title="Exportar JSON" className="px-1.5 py-0.5 border rounded text-[10px] cursor-pointer">JSON</button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ id: s.id, title: s.title, permanent: s.isDemo })}
                          title={s.isDemo ? 'Excluir estudo demonstrativo' : 'Mover para lixeira'}
                          className="p-1 text-[#9B2C2C] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Destructive action confirmation modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-6 rounded-md bg-[#FFFFFF] dark:bg-[#19211C] border border-[#DFD7C4] dark:border-[#2C3730] space-y-4">
            <h3 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              {confirmDelete.permanent ? 'Excluir definitivamente?' : 'Mover para a lixeira?'}
            </h3>
            <p className="text-xs text-[#65765D] dark:text-[#C4BCA8]">
              {confirmDelete.permanent
                ? `O estudo "${confirmDelete.title}" será removido permanentemente do banco de dados.`
                : `O estudo "${confirmDelete.title}" será movido para a lixeira e poderá ser restaurado depois.`}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDelete(null)} className="px-3.5 py-2 text-xs rounded border cursor-pointer">Cancelar</button>
              <button
                type="button"
                onClick={executeDelete}
                className="px-4 py-2 text-xs font-medium rounded bg-[#9B2C2C] text-white cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ==================== CALENDAR (America/Sao_Paulo) ==================== */
export function AdminCalendarView({
  onEdit,
  onNotify,
}: {
  onEdit: (id: number) => void;
  onNotify: (msg: string) => void;
}) {
  const todayStr = getTodaySaoPaulo();
  const [year, setYear] = useState(Number(todayStr.slice(0, 4)));
  const [month, setMonth] = useState(Number(todayStr.slice(5, 7)) - 1);
  const [studies, setStudies] = useState<Array<{ id: number; title: string; bibleReference: string; publishDateSp: string; status: string }>>([]);
  const [runs, setRuns] = useState<Array<{ id: number; startedAt: string; status: string; publishedStudiesCount: number; sentNewslettersCount: number; errorMessage: string }>>([]);
  const [schedulerConfigured, setSchedulerConfigured] = useState(false);

  const load = () => {
    authFetch('/api/admin/studies').then((r) => r.json()).then((d) => setStudies(d.items || []));
    authFetch('/api/admin/scheduler/runs').then((r) => r.json()).then((d) => {
      setRuns(d.runs || []);
      setSchedulerConfigured(Boolean(d.configured));
    });
  };

  useEffect(() => {
    load();
  }, []);

  const runSchedulerNow = async () => {
    const res = await authFetch('/api/admin/scheduler/run', { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify(json.error || 'Erro ao executar o agendador.');
      return;
    }
    onNotify(`Agendador executado: ${json.publishedStudiesCount ?? 0} publicado(s), ${json.sentNewslettersCount ?? 0} newsletter(s).`);
    load();
  };

  const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(Date.UTC(year, month, 15)));

  const cells = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            Calendário editorial
          </h1>
          <p className="text-xs text-[#776747]">Fuso oficial: America/Sao_Paulo</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { if (month === 0) { setMonth(11); setYear((y) => y - 1); } else setMonth((m) => m - 1); }} className="px-3 py-1.5 text-xs border rounded cursor-pointer">Anterior</button>
          <span className="text-sm font-medium capitalize px-2">{monthLabel}</span>
          <button type="button" onClick={() => { if (month === 11) { setMonth(0); setYear((y) => y + 1); } else setMonth((m) => m + 1); }} className="px-3 py-1.5 text-xs border rounded cursor-pointer">Próximo</button>
          <button type="button" onClick={runSchedulerNow} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer">
            <Play className="w-3 h-3" /> Executar agendador
          </button>
        </div>
      </div>

      {!schedulerConfigured && (
        <div className="p-3.5 rounded-md border border-[#DFD7C4] bg-[#F4EFE4] dark:bg-[#1B231E] text-xs text-[#65765D] dark:text-[#C4BCA8]">
          Para execução automática sem depender de acessos ao site, configure <code className="font-mono">SCHEDULER_SECRET</code> e aponte o Google Cloud Scheduler para <code className="font-mono">POST /api/internal/scheduler/run</code>.
        </div>
      )}

      <div className="grid grid-cols-7 gap-px bg-[#E5DEC9] dark:bg-[#242F28] border border-[#E5DEC9] dark:border-[#242F28] rounded-md overflow-hidden">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => (
          <div key={d} className="bg-[#F3EEE2] dark:bg-[#1F2823] text-center py-2 text-[11px] font-medium text-[#776747]">
            {d}
          </div>
        ))}
        {cells.map((day, idx) => {
          if (!day) return <div key={idx} className="bg-[#FAF7F0]/60 dark:bg-[#141916] min-h-[88px]" />;
          const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const dayStudies = studies.filter((s) => s.publishDateSp === dateKey);
          const isToday = dateKey === todayStr;
          return (
            <div key={idx} className={`bg-[#FFFFFF] dark:bg-[#19211C] min-h-[88px] p-1.5 ${isToday ? 'ring-1 ring-inset ring-[#B49A65]' : ''}`}>
              <p className="text-[11px] font-medium text-[#776747] tabular-nums">{day}</p>
              <div className="mt-1 space-y-1">
                {dayStudies.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onEdit(s.id)}
                    className={`w-full text-left px-1.5 py-1 rounded text-[10px] leading-tight truncate cursor-pointer ${
                      s.status === 'publicado'
                        ? 'bg-[#293D31] text-[#FAF7F0]'
                        : s.status === 'agendado'
                          ? 'bg-[#B49A65] text-[#1D2B22]'
                          : 'bg-[#EFE9DA] text-[#293D31]'
                    }`}
                  >
                    {s.bibleReference || s.title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-3">
          Últimas execuções do agendador
        </h2>
        <div className="border border-[#E5DEC9] dark:border-[#242F28] rounded-md overflow-x-auto bg-[#FFFFFF] dark:bg-[#19211C]">
          <table className="w-full text-xs">
            <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747]">
              <tr>
                <th className="text-left px-4 py-2">Data/Hora</th>
                <th className="text-left px-4 py-2">Status</th>
                <th className="text-right px-4 py-2">Publicados</th>
                <th className="text-right px-4 py-2">Newsletters</th>
                <th className="text-left px-4 py-2">Observação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
              {runs.length === 0 && <tr><td colSpan={5} className="px-4 py-4 text-center text-[#776747]">Nenhuma execução registrada.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2 tabular-nums">{formatDateTimePtBr(r.startedAt)}</td>
                  <td className="px-4 py-2 capitalize">{r.status}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.publishedStudiesCount}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.sentNewslettersCount}</td>
                  <td className="px-4 py-2 text-[#776747]">{r.errorMessage || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ==================== MEDIA LIBRARY ==================== */
export function AdminMediaView({ onNotify }: NotifyProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Array<{ id: number; url: string; filename: string; altText: string; folder: string; sizeBytes: number; width: number; height: number; storageProvider: string }>>([]);
  const [gcsConfigured, setGcsConfigured] = useState(false);
  const [uploadBlockedInProd, setUploadBlockedInProd] = useState(false);
  const [folder, setFolder] = useState('artigos');
  const [altText, setAltText] = useState('');
  const [uploading, setUploading] = useState(false);

  const load = () => {
    authFetch('/api/admin/media')
      .then((r) => r.json())
      .then((d) => {
        setItems(d.items || []);
        setGcsConfigured(Boolean(d.storageStatus?.configured));
        setUploadBlockedInProd(Boolean(d.storageStatus?.productionLocalUploadBlocked));
      })
      .catch(() => onNotify('Não foi possível carregar a biblioteca de mídia.'));
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', folder);
      fd.append('altText', altText || file.name.replace(/\.[^.]+$/, ''));
      const res = await authFetch('/api/admin/media/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setAltText('');
      onNotify(json.pendingGcs ? 'Convertida para WebP em modo local temporário (configure GCS).' : 'Imagem enviada para o Google Cloud Storage.');
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha no upload.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await authFetch(`/api/admin/media/${id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify(json.error || 'Não foi possível remover o arquivo.');
      return;
    }
    onNotify('Arquivo removido.');
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Biblioteca de mídia
        </h1>
      </div>

      {!gcsConfigured && (
        <div className="p-4 rounded-md border border-[#DFD7C4] bg-[#F4EFE4] dark:bg-[#1B231E] text-xs text-[#65765D] dark:text-[#C4BCA8]">
          <strong>Armazenamento permanente pendente:</strong> crie o bucket <code className="font-mono">raizes-na-palavra-media</code> no Google Cloud Storage e defina <code className="font-mono">GCS_MEDIA_BUCKET_NAME</code> no Cloud Run.
          {uploadBlockedInProd
            ? ' Em produção, o envio está bloqueado para evitar perda de imagens após reinicialização do contêiner.'
            : ' Em ambiente de desenvolvimento, os uploads são salvos temporariamente em preview local.'}
        </div>
      )}

      <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-3">
          <label className="block text-[11px] text-[#776747] mb-1">Pasta / coleção</label>
          <select value={folder} onChange={(e) => setFolder(e.target.value)} className="w-full px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]">
            <option value="posts">Posts</option>
            <option value="capas">Capas</option>
            <option value="reflexoes">Reflexões</option>
            <option value="artigos">Artigos</option>
            <option value="galerias">Galerias</option>
          </select>
        </div>
        <div className="sm:col-span-6">
          <label className="block text-[11px] text-[#776747] mb-1">Texto alternativo (SEO e acessibilidade)</label>
          <input type="text" placeholder="Descrição da imagem..." value={altText} onChange={(e) => setAltText(e.target.value)} className="w-full px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
        </div>
        <div className="sm:col-span-3">
          <button
            type="button"
            disabled={uploading || uploadBlockedInProd}
            onClick={() => inputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Otimizando...' : 'Enviar imagem'}
          </button>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="sr-only" onChange={(e) => { if (e.target.files?.[0]) handleUpload(e.target.files[0]); e.target.value = ''; }} />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {items.map((item) => (
          <div key={item.id} className="rounded-md border border-[#E5DEC9] dark:border-[#242F28] bg-[#FFFFFF] dark:bg-[#19211C] overflow-hidden">
            <img src={item.url} alt={item.altText} className="w-full aspect-[4/3] object-cover" />
            <div className="p-3 space-y-1">
              <p className="text-xs font-medium truncate">{item.filename}</p>
              <p className="text-[11px] text-[#776747] tabular-nums">
                {item.width}×{item.height} · {(item.sizeBytes / 1024).toFixed(0)} KB · {item.storageProvider === 'gcs' ? 'GCS' : 'Preview'}
              </p>
              <div className="pt-1 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(item.url);
                    onNotify('URL copiada.');
                  }}
                  className="text-[11px] text-[#293D31] dark:text-[#C9B282] underline cursor-pointer"
                >
                  Copiar URL
                </button>
                <button type="button" onClick={() => handleDelete(item.id)} className="text-[#9B2C2C] cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <p className="col-span-full text-center py-10 text-xs text-[#776747]">
            Nenhuma imagem enviada ainda. Envie imagens diretamente do computador, celular ou tablet.
          </p>
        )}
      </div>
    </div>
  );
}

/* ==================== SUBSCRIBERS ==================== */
export function AdminSubscribersView({ onNotify }: NotifyProps) {
  const [filter, setFilter] = useState('');
  const [items, setItems] = useState<Array<{ id: number; email: string; firstName: string; status: string; suppressedReason: string; confirmedAt: string | null; createdAt: string }>>([]);

  const load = () => {
    const qs = filter ? `?status=${filter}` : '';
    authFetch(`/api/admin/subscribers${qs}`).then((r) => r.json()).then((d) => setItems(d.items || []));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const exportCsv = async () => {
    const res = await authFetch('/api/admin/subscribers/export.csv');
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      onNotify(json.error || 'Não foi possível exportar o CSV.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `assinantes-raizes-${getTodaySaoPaulo()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const unsubscribe = async (id: number) => {
    const res = await authFetch(`/api/admin/subscribers/${id}/unsubscribe`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify(json.error || 'Não foi possível descadastrar o assinante.');
      return;
    }
    onNotify('Assinante descadastrado.');
    load();
  };

  const remove = async (id: number) => {
    const res = await authFetch(`/api/admin/subscribers/${id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify(json.error || 'Não foi possível excluir o registro.');
      return;
    }
    onNotify('Registro excluído conforme solicitação LGPD.');
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Assinantes
        </h1>
        <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Exportar CSV
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { label: 'Todos', val: '' },
          { label: 'Ativos', val: 'ativo' },
          { label: 'Pendentes', val: 'pendente' },
          { label: 'Descadastrados', val: 'descadastrado' },
          { label: 'Suprimidos', val: 'suprimido' },
        ].map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => setFilter(t.val)}
            className={`px-3 py-1.5 text-xs rounded-md cursor-pointer ${filter === t.val ? 'bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B]' : 'border border-[#DFD7C4] dark:border-[#2C3730]'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
        <table className="w-full text-xs">
          <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747]">
            <tr>
              <th className="text-left px-4 py-2.5">E-mail</th>
              <th className="text-left px-4 py-2.5">Nome</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5">Inscrito em</th>
              <th className="text-right px-4 py-2.5">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
            {items.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-[#776747]">Nenhum assinante nesta categoria.</td></tr>}
            {items.map((sub) => (
              <tr key={sub.id}>
                <td className="px-4 py-2.5 font-medium">{sub.email}</td>
                <td className="px-4 py-2.5">{sub.firstName || '—'}</td>
                <td className="px-4 py-2.5 capitalize">{sub.status}{sub.suppressedReason ? ` (${sub.suppressedReason})` : ''}</td>
                <td className="px-4 py-2.5 tabular-nums">{formatDateTimePtBr(sub.createdAt)}</td>
                <td className="px-4 py-2.5 text-right space-x-2">
                  {sub.status === 'ativo' && (
                    <button type="button" onClick={() => unsubscribe(sub.id)} className="text-[#776747] underline cursor-pointer">Descadastrar</button>
                  )}
                  <button type="button" onClick={() => remove(sub.id)} className="text-[#9B2C2C] underline cursor-pointer">Excluir</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ==================== NEWSLETTERS ==================== */
export function AdminNewslettersView({ onNotify }: NotifyProps) {
  const [items, setItems] = useState<Array<{ id: number; subject: string; mode: string; status: string; sentAt: string | null; deliveredCount: number; bouncedCount: number; complainedCount: number; lastError: string }>>([]);
  const [eligible, setEligible] = useState<Array<{ id: number; title: string; bibleReference: string; publishDateSp: string }>>([]);
  const [resendOk, setResendOk] = useState(false);

  const [studyId, setStudyId] = useState('');
  const [mode, setMode] = useState<'summary' | 'full'>('summary');
  const [subject, setSubject] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [scheduledForSp, setScheduledForSp] = useState('');

  const load = () => {
    authFetch('/api/admin/newsletters').then((r) => r.json()).then((d) => {
      setItems(d.items || []);
      setEligible(d.eligibleStudies || []);
      setResendOk(Boolean(d.resendStatus?.configured && d.resendStatus?.hasSegmentId));
    });
  };

  useEffect(() => {
    load();
  }, []);

  const handleSendTest = async () => {
    if (!studyId || !testEmail) {
      onNotify('Selecione o estudo e informe o e-mail de teste.');
      return;
    }
    const res = await authFetch('/api/admin/newsletters/test', {
      method: 'POST',
      body: JSON.stringify({ studyId: Number(studyId), mode, subject, toEmail: testEmail }),
    });
    const json = await res.json();
    onNotify(json.message || json.error || 'Ação concluída.');
    load();
  };

  const handleSendBroadcast = async () => {
    if (!studyId) {
      onNotify('Selecione um estudo publicado real.');
      return;
    }
    const res = await authFetch('/api/admin/newsletters/send', {
      method: 'POST',
      body: JSON.stringify({ studyId: Number(studyId), mode, subject, previewText, scheduledForSp }),
    });
    const json = await res.json();
    if (!res.ok) onNotify(json.error || 'Erro ao enviar broadcast.');
    else onNotify(json.scheduled ? 'Newsletter agendada!' : 'Broadcast enviado via Resend!');
    load();
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
        Newsletters (Resend Broadcasts)
      </h1>

      {!resendOk && (
        <div className="p-4 rounded-md border border-[#DFD7C4] bg-[#F4EFE4] dark:bg-[#1B231E] text-xs text-[#65765D] dark:text-[#C4BCA8]">
          <strong>Configuração externa pendente:</strong> adicione <code className="font-mono">RESEND_API_KEY</code>, <code className="font-mono">RESEND_FROM_EMAIL</code>, <code className="font-mono">RESEND_SEGMENT_ID</code> e <code className="font-mono">RESEND_WEBHOOK_SECRET</code> (SPF, DKIM e DMARC no domínio remetente) para habilitar envios reais.
        </div>
      )}

      <div className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-4">
        <h2 className="font-display text-2xl font-semibold">Disparar ou agendar newsletter</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select value={studyId} onChange={(e) => setStudyId(e.target.value)} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]">
            <option value="">Selecione um estudo publicado (não demonstrativo)...</option>
            {eligible.map((s) => (
              <option key={s.id} value={s.id}>{s.bibleReference ? `${s.bibleReference} — ` : ''}{s.title}</option>
            ))}
          </select>
          <select value={mode} onChange={(e) => setMode(e.target.value as 'summary' | 'full')} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]">
            <option value="summary">Formato resumido com link (padrão)</option>
            <option value="full">Estudo completo no e-mail</option>
          </select>
          <input type="text" placeholder="Assunto personalizado (opcional)" value={subject} onChange={(e) => setSubject(e.target.value)} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
          <input type="text" placeholder="Texto de pré-visualização (opcional)" value={previewText} onChange={(e) => setPreviewText(e.target.value)} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
          <input type="datetime-local" value={scheduledForSp} onChange={(e) => setScheduledForSp(e.target.value)} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
          <input type="email" placeholder="E-mail para disparo de teste" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className="px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleSendTest} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer">
            <Mail className="w-3.5 h-3.5" /> Enviar teste
          </button>
          <button type="button" onClick={handleSendBroadcast} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer">
            <Send className="w-3.5 h-3.5" /> {scheduledForSp ? 'Agendar newsletter' : 'Enviar broadcast agora'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
        <table className="w-full text-xs">
          <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747]">
            <tr>
              <th className="text-left px-4 py-2.5">Assunto</th>
              <th className="text-left px-4 py-2.5">Formato</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5">Entregues</th>
              <th className="text-right px-4 py-2.5">Rejeições</th>
              <th className="text-left px-4 py-2.5">Detalhe</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
            {items.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-[#776747]">Sem histórico ainda.</td></tr>}
            {items.map((n) => (
              <tr key={n.id}>
                <td className="px-4 py-2.5 font-medium">{n.subject}</td>
                <td className="px-4 py-2.5">{n.mode === 'full' ? 'Completo' : 'Resumo'}</td>
                <td className="px-4 py-2.5 capitalize">{n.status}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{n.deliveredCount}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{n.bouncedCount}</td>
                <td className="px-4 py-2.5 text-[#776747] max-w-[220px] truncate">{n.lastError || (n.sentAt ? formatDateTimePtBr(n.sentAt) : '—')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ==================== SETTINGS, ADMINS, AUDIT LOGS & BACKUP ==================== */
export function AdminSettingsView({ onNotify }: NotifyProps) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [integrations, setIntegrations] = useState<{
    gcs: { configured: boolean; backupConfigured?: boolean; mediaBucketName?: string | null; backupBucketName?: string | null };
    resend: { configured: boolean; hasSegmentId: boolean; hasWebhookSecret: boolean };
    schedulerConfigured: boolean;
  } | null>(null);
  const [admins, setAdmins] = useState<Array<{ id: number; email: string; name: string; role: string; active: boolean; revokedAt: string | null }>>([]);
  const [logs, setLogs] = useState<Array<{ id: number; adminEmail: string; action: string; entityType: string; createdAt: string }>>([]);
  const [requests, setRequests] = useState<Array<{ id: number; email: string; requestType: string; message: string; status: string; createdAt: string }>>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');

  const load = () => {
    authFetch('/api/admin/settings')
      .then((r) => r.json())
      .then((d) => {
        setSettings(d.settings || {});
        setIntegrations(d.integrations || null);
      });
    authFetch('/api/admin/admins').then((r) => r.json()).then((d) => setAdmins(d.items || []));
    authFetch('/api/admin/audit-logs').then((r) => r.json()).then((d) => setLogs(d.items || []));
    authFetch('/api/admin/data-requests').then((r) => r.json()).then((d) => setRequests(d.items || []));
  };

  useEffect(() => {
    load();
  }, []);

  const saveSettings = async () => {
    const res = await authFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
    const json = await res.json().catch(() => ({}));
    onNotify(res.ok ? 'Configurações salvas com sucesso.' : json.error || 'Erro ao salvar configurações.');
  };

  const addAdmin = async () => {
    if (!newAdminEmail.trim()) return;
    const res = await authFetch('/api/admin/admins', {
      method: 'POST',
      body: JSON.stringify({ email: newAdminEmail.trim(), name: newAdminName.trim(), role: 'editor' }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewAdminEmail('');
      setNewAdminName('');
      onNotify('Administrador autorizado.');
      load();
    } else {
      onNotify(json.error || 'Não foi possível autorizar o administrador.');
    }
  };

  const toggleAdmin = async (id: number, active: boolean) => {
    const res = await authFetch(`/api/admin/admins/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) onNotify(json.error || 'Não foi possível alterar.');
    else {
      onNotify(active ? 'Acesso reativado.' : 'Acesso revogado imediatamente.');
      load();
    }
  };

  const exportArchive = async () => {
    const res = await authFetch('/api/admin/export/archive.json');
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      onNotify(json.error || 'Não foi possível exportar o acervo.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `raizes-na-palavra-acervo-${getTodaySaoPaulo()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resolveRequest = async (id: number) => {
    const res = await authFetch(`/api/admin/data-requests/${id}/resolve`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify(json.error || 'Não foi possível concluir a solicitação.');
      return;
    }
    onNotify('Solicitação LGPD concluída.');
    load();
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Configurações, segurança e backup
        </h1>
        <button type="button" onClick={exportArchive} className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#293D31] text-[#293D31] dark:border-[#C9B282] dark:text-[#C9B282] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Exportar acervo completo (.json)
        </button>
      </div>

      {/* General & Editable Pages */}
      <section className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-4">
        <h2 className="font-display text-2xl font-semibold">Identidade e páginas institucionais</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { key: 'site_name', label: 'Nome do site' },
            { key: 'site_slogan', label: 'Slogan' },
            { key: 'contact_email', label: 'E-mail de contato (LGPD)' },
            { key: 'reference_translation', label: 'Tradução bíblica de referência' },
            { key: 'hero_title', label: 'Título do hero' },
            { key: 'ga4_measurement_id', label: 'Google Analytics 4 (opcional, ex.: G-XXXX)' },
            { key: 'gsc_verification_token', label: 'Google Search Console (token meta opcional)' },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-[11px] text-[#776747] mb-1">{f.label}</label>
              <input
                type="text"
                value={settings[f.key] || ''}
                onChange={(e) => setSettings((s) => ({ ...s, [f.key]: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
          ))}
        </div>
        <div>
          <label className="block text-[11px] text-[#776747] mb-1">Texto da página Sobre</label>
          <textarea
            rows={7}
            value={settings.about_content || ''}
            onChange={(e) => setSettings((s) => ({ ...s, about_content: e.target.value }))}
            className="w-full px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
          />
        </div>
        <div>
          <label className="block text-[11px] text-[#776747] mb-1">Texto da Política de Privacidade</label>
          <textarea
            rows={7}
            value={settings.privacy_content || ''}
            onChange={(e) => setSettings((s) => ({ ...s, privacy_content: e.target.value }))}
            className="w-full px-3 py-2 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
          />
        </div>
        <button type="button" onClick={saveSettings} className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer">
          <Check className="w-3.5 h-3.5" /> Salvar configurações
        </button>
      </section>

      {/* Admins Management */}
      <section className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-4">
        <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-[#B49A65]" /> Administradores autorizados
        </h2>
        <p className="text-xs text-[#65765D]">
          Administradores revogados perdem o acesso imediatamente e nunca são reativados pela variável de bootstrap.
        </p>
        <div className="flex flex-wrap gap-2">
          <input type="email" placeholder="E-mail Google autorizado" value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} className="px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
          <input type="text" placeholder="Nome" value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)} className="px-3 py-1.5 text-xs rounded border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]" />
          <button type="button" onClick={addAdmin} className="px-3.5 py-1.5 text-xs font-medium rounded bg-[#293D31] text-[#FAF7F0] cursor-pointer">Autorizar</button>
        </div>
        <div className="divide-y divide-[#EDE7D9] dark:divide-[#242F28] border-t border-[#E5DEC9] dark:border-[#242F28]">
          {admins.map((a) => (
            <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
              <div>
                <p className="font-medium">{a.email} <span className="text-[#776747]">({a.role})</span></p>
                <p className="text-[11px] text-[#776747]">{a.active ? 'Ativo' : `Revogado em ${formatDateTimePtBr(a.revokedAt)}`}</p>
              </div>
              <button
                type="button"
                onClick={() => toggleAdmin(a.id, !a.active)}
                className={`px-2.5 py-1 rounded border cursor-pointer ${a.active ? 'border-[#9B2C2C] text-[#9B2C2C]' : 'border-[#293D31] text-[#293D31]'}`}
              >
                {a.active ? 'Revogar' : 'Reativar'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* LGPD Requests */}
      <section className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3">
        <h2 className="font-display text-2xl font-semibold">Solicitações LGPD</h2>
        <div className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
          {requests.length === 0 && <p className="text-xs text-[#776747]">Nenhuma solicitação registrada.</p>}
          {requests.map((r) => (
            <div key={r.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <div>
                <p className="font-medium">{r.email} · <span className="capitalize">{r.requestType}</span></p>
                <p className="text-[#776747]">{r.message || 'Sem observações'} · {formatDateTimePtBr(r.createdAt)}</p>
              </div>
              {r.status === 'aberta' ? (
                <button type="button" onClick={() => resolveRequest(r.id)} className="px-3 py-1 rounded bg-[#293D31] text-[#FAF7F0] cursor-pointer">Concluir</button>
              ) : (
                <span className="text-[#65765D]">Concluída</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Audit Logs */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Logs administrativos recentes</h2>
        <div className="overflow-x-auto border border-[#E5DEC9] dark:border-[#242F28] rounded-md bg-[#FFFFFF] dark:bg-[#19211C]">
          <table className="w-full text-xs">
            <thead className="bg-[#F3EEE2] dark:bg-[#1F2823] text-[#776747]">
              <tr>
                <th className="text-left px-4 py-2">Quando</th>
                <th className="text-left px-4 py-2">Admin</th>
                <th className="text-left px-4 py-2">Ação</th>
                <th className="text-left px-4 py-2">Entidade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDE7D9] dark:divide-[#242F28]">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 tabular-nums">{formatDateTimePtBr(l.createdAt)}</td>
                  <td className="px-4 py-2">{l.adminEmail}</td>
                  <td className="px-4 py-2 font-mono text-[11px]">{l.action}</td>
                  <td className="px-4 py-2">{l.entityType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Integrations Status (moved from Dashboard) */}
      {integrations && (
        <section className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C] space-y-3 text-xs">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
              Integrações externas
            </h2>
            <p className="text-[11px] text-[#776747] dark:text-[#AFA38A] mt-0.5">
              Chaves e segredos são gerenciados somente no Google Secret Manager / Cloud Run (nunca no painel).
            </p>
          </div>
          <div className="divide-y divide-[#EDE7D9] dark:divide-[#242F28] border-t border-[#E5DEC9] dark:border-[#242F28]">
            {[
              {
                label: 'Imagens permanentes (GCS)',
                detail: integrations.gcs.configured ? integrations.gcs.mediaBucketName || 'GCS_MEDIA_BUCKET_NAME ativo' : 'Configure GCS_MEDIA_BUCKET_NAME',
                ok: integrations.gcs.configured,
              },
              {
                label: 'Bucket privado de backups (GCS)',
                detail: integrations.gcs.backupConfigured ? integrations.gcs.backupBucketName || 'GCS_BACKUP_BUCKET_NAME ativo' : 'Configure GCS_BACKUP_BUCKET_NAME',
                ok: Boolean(integrations.gcs.backupConfigured),
              },
              {
                label: 'Cloud Scheduler (15 min)',
                detail: integrations.schedulerConfigured ? 'SCHEDULER_SECRET configurado' : 'Configure SCHEDULER_SECRET',
                ok: integrations.schedulerConfigured,
              },
              {
                label: 'Resend API e remetente',
                detail: integrations.resend.configured ? 'RESEND_API_KEY e RESEND_FROM_EMAIL ativos' : 'Pendente do domínio próprio (RESEND_API_KEY e RESEND_FROM_EMAIL)',
                ok: integrations.resend.configured,
              },
              {
                label: 'Segmento Resend (Broadcasts)',
                detail: integrations.resend.hasSegmentId ? 'RESEND_SEGMENT_ID ativo' : 'Pendente do domínio próprio (RESEND_SEGMENT_ID)',
                ok: integrations.resend.hasSegmentId,
              },
              {
                label: 'Webhook Resend / Svix',
                detail: integrations.resend.hasWebhookSecret ? 'RESEND_WEBHOOK_SECRET ativo' : 'Pendente do domínio próprio (RESEND_WEBHOOK_SECRET)',
                ok: integrations.resend.hasWebhookSecret,
              },
            ].map((item) => (
              <div key={item.label} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-[#293D31] dark:text-[#ECE7DA]">{item.label}</p>
                  <p className="text-[11px] text-[#776747] dark:text-[#AFA38A]">{item.detail}</p>
                </div>
                <span className={item.ok ? 'font-medium text-[#293D31] dark:text-[#C9B282]' : 'text-[#776747] dark:text-[#AFA38A]'}>
                  {item.ok ? 'Ativa' : 'Pendente'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Operational Checklist */}
      <section className="p-5 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#F4EFE4] dark:bg-[#1B231E] text-xs space-y-2 leading-relaxed">
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Guia rápido de produção e backups
        </h2>
        <p><strong>1. Domínio e DNS do Resend:</strong> quando registrar o domínio próprio, configure registros <code>SPF</code>, <code>DKIM</code> e <code>DMARC</code> no DNS e defina <code>RESEND_API_KEY</code>, <code>RESEND_FROM_EMAIL</code>, <code>RESEND_SEGMENT_ID</code> e <code>RESEND_WEBHOOK_SECRET</code> no Secret Manager / Cloud Run.</p>
        <p><strong>2. Armazenamento permanente:</strong> crie o bucket público <code>raizes-na-palavra-media</code> e defina <code>GCS_MEDIA_BUCKET_NAME</code> no Cloud Run (imagens WebP permanentes).</p>
        <p><strong>3. Agendamento persistente:</strong> crie um job no Google Cloud Scheduler a cada 15 minutos (<code>*/15 * * * *</code>, fuso <code>America/Sao_Paulo</code>) apontando para <code>POST /api/internal/scheduler/run</code> com cabeçalho <code>X-Scheduler-Secret</code> igual a <code>SCHEDULER_SECRET</code>.</p>
        <p><strong>4. Backups (30 dias):</strong> ative backups automáticos diários no Cloud SQL (retenção 30 dias) e exportação diária para o bucket privado <code>raizes-na-palavra-backups</code> (<code>GCS_BACKUP_BUCKET_NAME</code>) + exportação JSON periódica acima.</p>
      </section>
    </div>
  );
}
