import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';

interface NewsletterActionPageProps {
  mode: 'confirm' | 'unsubscribe';
  onNavigate: (path: string) => void;
}

export function NewsletterActionPage({ mode, onNavigate }: NewsletterActionPageProps) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token') || '';
    if (!token) {
      setStatus('error');
      setMessage('Link inválido ou incompleto.');
      return;
    }

    const endpoint =
      mode === 'confirm' ? '/api/public/newsletter/confirm' : '/api/public/newsletter/unsubscribe';

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Não foi possível concluir a ação.');
        setStatus('ok');
        setMessage(json.message);
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Erro ao processar solicitação.');
      });
  }, [mode]);

  return (
    <div className="max-w-lg mx-auto px-4 py-20 text-center">
      {status === 'loading' && (
        <div className="space-y-4">
          <Loader2 className="w-8 h-8 mx-auto animate-spin text-[#293D31] dark:text-[#C9B282]" />
          <p className="font-reading text-base">
            {mode === 'confirm' ? 'Confirmando sua assinatura...' : 'Processando cancelamento...'}
          </p>
        </div>
      )}

      {status === 'ok' && (
        <div className="p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
          <div className="w-11 h-11 mx-auto rounded-full bg-[#293D31]/10 dark:bg-[#B49A65]/15 text-[#293D31] dark:text-[#C9B282] flex items-center justify-center mb-4">
            <Check className="w-5 h-5" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            {mode === 'confirm' ? 'Assinatura confirmada' : 'Assinatura cancelada'}
          </h1>
          <p className="mt-3 font-reading text-sm text-[#65765D] dark:text-[#C4BCA8]">{message}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-5 py-2.5 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
          >
            Voltar ao início
          </button>
        </div>
      )}

      {status === 'error' && (
        <div className="p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
          <div className="w-11 h-11 mx-auto rounded-full bg-[#9B2C2C]/10 text-[#9B2C2C] dark:text-[#F4A6A6] flex items-center justify-center mb-4">
            <X className="w-5 h-5" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
            Não foi possível concluir
          </h1>
          <p className="mt-3 font-reading text-sm text-[#65765D] dark:text-[#C4BCA8]">{message}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-5 py-2.5 text-sm font-medium rounded-md bg-[#293D31] text-[#FAF7F0] dark:bg-[#B49A65] dark:text-[#18211B] cursor-pointer"
          >
            Ir para a página inicial
          </button>
        </div>
      )}
    </div>
  );
}
