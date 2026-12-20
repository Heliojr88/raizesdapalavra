import { useState, type FormEvent } from 'react';
import { Check, Loader2 } from 'lucide-react';

interface NewsletterFormProps {
  source?: string;
  variant?: 'card' | 'inline' | 'banner';
  compact?: boolean;
}

export function NewsletterForm({ source = 'home', variant = 'card', compact = false }: NewsletterFormProps) {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(''); // honeypot
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!email.trim()) {
      setFeedback({ type: 'error', text: 'Informe seu endereço de e-mail.' });
      return;
    }
    if (!consent) {
      setFeedback({ type: 'error', text: 'Marque a caixa de consentimento para receber os estudos gratuitos.' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/public/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          firstName: firstName.trim(),
          consent: true,
          source,
          website,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Não foi possível concluir a inscrição.' });
      } else {
        setFeedback({
          type: data.pendingProvider ? 'info' : 'success',
          text: data.message,
        });
        if (!data.alreadySubscribed) {
          setEmail('');
          setFirstName('');
          setConsent(false);
        }
      }
    } catch {
      setFeedback({ type: 'error', text: 'Falha de conexão. Tente novamente em instantes.' });
    } finally {
      setLoading(false);
    }
  };

  if (feedback?.type === 'success' || feedback?.type === 'info') {
    return (
      <div className="py-5 px-6 rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#1B231E] text-center">
        <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#293D31]/10 dark:bg-[#B49A65]/15 text-[#293D31] dark:text-[#C9B282] mb-3">
          <Check className="w-5 h-5" />
        </div>
        <p className="font-reading text-base text-[#252822] dark:text-[#ECE7DA] leading-relaxed">
          {feedback.text}
        </p>
        <button
          type="button"
          onClick={() => setFeedback(null)}
          className="mt-4 text-xs font-medium text-[#776747] dark:text-[#C9B282] underline underline-offset-4 hover:text-[#293D31] dark:hover:text-[#FAF7F0] cursor-pointer"
        >
          Cadastrar outro e-mail
        </button>
      </div>
    );
  }

  const isDark = variant === 'banner';

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
      {/* Hidden honeypot against spam bots */}
      <input
        type="text"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        className="sr-only"
        aria-hidden="true"
      />

      <div className={compact ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
        <div>
          <label
            htmlFor={`nl-email-${source}`}
            className={`block text-xs font-medium mb-1.5 ${isDark ? 'text-[#EDE8DC]/85' : 'text-[#776747] dark:text-[#BFB59D]'}`}
          >
            E-mail obrigatório
          </label>
          <input
            id={`nl-email-${source}`}
            type="email"
            required
            placeholder="seu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#141916] text-[#252822] dark:text-[#ECE7DA] placeholder:text-[#9A907A] focus:outline-none focus:ring-2 focus:ring-[#B49A65]/50 focus:border-[#B49A65]"
          />
        </div>
        <div>
          <label
            htmlFor={`nl-name-${source}`}
            className={`block text-xs font-medium mb-1.5 ${isDark ? 'text-[#EDE8DC]/85' : 'text-[#776747] dark:text-[#BFB59D]'}`}
          >
            Primeiro nome (opcional)
          </label>
          <input
            id={`nl-name-${source}`}
            type="text"
            placeholder="Como podemos chamá-lo?"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-md border border-[#D8CEB6] dark:border-[#344037] bg-[#FFFFFF] dark:bg-[#141916] text-[#252822] dark:text-[#ECE7DA] placeholder:text-[#9A907A] focus:outline-none focus:ring-2 focus:ring-[#B49A65]/50 focus:border-[#B49A65]"
          />
        </div>
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-[#CFC4AA] text-[#293D31] focus:ring-[#B49A65]"
        />
        <span className={`text-xs leading-relaxed ${isDark ? 'text-[#EDE8DC]/80' : 'text-[#65765D] dark:text-[#B9B09A]'}`}>
          Concordo em receber gratuitamente os estudos bíblicos diários por e-mail e li a{' '}
          <a href="/privacidade" className="underline underline-offset-2 hover:text-[#B49A65]">
            Política de Privacidade
          </a>
          . Posso cancelar minha assinatura a qualquer momento.
        </span>
      </label>

      {feedback?.type === 'error' && (
        <p className="text-xs font-medium text-[#9B2C2C] dark:text-[#F4A6A6]" role="alert">
          {feedback.text}
        </p>
      )}

      <div className="pt-1">
        <button
          type="submit"
          disabled={loading}
          className={`inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
            isDark
              ? 'bg-[#B49A65] text-[#1E2D24] hover:bg-[#C4AB76]'
              : 'bg-[#293D31] text-[#FAF7F0] hover:bg-[#1E2D24] dark:bg-[#B49A65] dark:text-[#18211B] dark:hover:bg-[#C9B282]'
          }`}
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          Assinar gratuitamente
        </button>
      </div>
    </form>
  );
}
