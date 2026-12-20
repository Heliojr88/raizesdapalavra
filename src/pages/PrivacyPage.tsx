import { useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2 } from 'lucide-react';

export function PrivacyPage() {
  const [content, setContent] = useState('');
  const [contactEmail, setContactEmail] = useState('contato@raizesnapalavra.com.br');

  const [email, setEmail] = useState('');
  const [requestType, setRequestType] = useState<'acesso' | 'exclusao' | 'correcao'>('exclusao');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/public/settings')
      .then((r) => r.json())
      .then((d) => {
        setContent(d.settings?.privacy_content || '');
        if (d.settings?.contact_email) setContactEmail(d.settings.contact_email);
      })
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/public/privacy/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, requestType, message, website }),
      });
      const json = await res.json();
      if (!res.ok) setFeedback({ type: 'err', text: json.error || 'Erro ao enviar solicitação.' });
      else {
        setFeedback({ type: 'ok', text: json.message });
        setEmail('');
        setMessage('');
      }
    } catch {
      setFeedback({ type: 'err', text: 'Falha de conexão. Tente novamente.' });
    } finally {
      setLoading(false);
    }
  };

  const blocks = content.split(/\n\s*\n/).filter(Boolean);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
        LGPD · Transparência
      </p>
      <h1 className="mt-2 font-display text-4xl sm:text-5xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
        Política de Privacidade
      </h1>

      <div className="mt-8 editorial-prose space-y-4">
        {blocks.map((block, i) => {
          if (block.startsWith('### ')) {
            return <h2 key={i}>{block.replace(/^###\s+/, '')}</h2>;
          }
          return <p key={i}>{block}</p>;
        })}
      </div>

      <section className="mt-14 p-6 sm:p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Solicitações sobre seus dados pessoais
        </h2>
        <p className="mt-2 text-sm text-[#65765D] dark:text-[#C4BCA8]">
          Você também pode escrever para <strong>{contactEmail}</strong> ou utilizar o formulário abaixo para solicitar acesso, correção ou exclusão dos seus dados.
        </p>

        {feedback?.type === 'ok' ? (
          <div className="mt-6 p-4 rounded-md bg-[#F4EFE4] dark:bg-[#1B231E] flex items-center gap-3 text-sm text-[#293D31] dark:text-[#ECE7DA]">
            <Check className="w-5 h-5 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <input
              type="text"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#776747] dark:text-[#C9B282] mb-1.5">
                  Seu e-mail
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#776747] dark:text-[#C9B282] mb-1.5">
                  Tipo de solicitação
                </label>
                <select
                  value={requestType}
                  onChange={(e) => setRequestType(e.target.value as 'acesso' | 'exclusao' | 'correcao')}
                  className="w-full px-3.5 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
                >
                  <option value="exclusao">Exclusão definitiva dos dados</option>
                  <option value="acesso">Acesso aos dados armazenados</option>
                  <option value="correcao">Correção cadastral</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#776747] dark:text-[#C9B282] mb-1.5">
                Observações (opcional)
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FAF7F0] dark:bg-[#141916]"
              />
            </div>
            {feedback?.type === 'err' && (
              <p className="text-xs text-[#9B2C2C] dark:text-[#F4A6A6]">{feedback.text}</p>
            )}
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              Enviar solicitação
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
