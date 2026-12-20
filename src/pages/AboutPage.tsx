import { useEffect, useState } from 'react';
import { NewsletterForm } from '../components/NewsletterForm.tsx';
import type { SiteSettingsMap } from '../types.ts';

interface AboutPageProps {
  initialSettings?: SiteSettingsMap;
}

export function AboutPage({ initialSettings }: AboutPageProps) {
  const [content, setContent] = useState(initialSettings?.about_content || '');

  useEffect(() => {
    if (content) return;
    fetch('/api/public/settings')
      .then((r) => r.json())
      .then((d) => setContent(d.settings?.about_content || ''))
      .catch(() => undefined);
  }, [content]);

  const paragraphs = (content || '').split(/\n\s*\n/).filter(Boolean);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <p className="text-xs font-sans tracking-[0.14em] uppercase text-[#776747] dark:text-[#C9B282]">
        Nosso propósito
      </p>
      <h1 className="mt-2 font-display text-4xl sm:text-5xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
        Sobre o Raízes na Palavra
      </h1>

      <div className="mt-8 editorial-prose text-lg space-y-5">
        {paragraphs.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>

      <section className="mt-14 pt-10 border-t border-[#E5DEC9] dark:border-[#242F28]">
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA] mb-4">
          Fundamentação doutrinária
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm font-reading text-[#65765D] dark:text-[#C4BCA8]">
          <p>Autoridade e suficiência das Escrituras Sagradas (Sola Scriptura).</p>
          <p>Centralidade de Jesus Cristo em toda a revelação bíblica.</p>
          <p>Salvação somente pela graça, mediante a fé em Cristo.</p>
          <p>Santificação, oração, comunhão na igreja local e dependência do Espírito Santo.</p>
        </div>
      </section>

      <section className="mt-14 p-6 sm:p-8 rounded-md border border-[#DFD7C4] dark:border-[#2C3730] bg-[#FFFFFF] dark:bg-[#19211C]">
        <h2 className="font-display text-2xl font-semibold text-[#293D31] dark:text-[#ECE7DA]">
          Caminhe conosco diariamente
        </h2>
        <p className="mt-2 mb-6 font-reading text-sm text-[#65765D] dark:text-[#C4BCA8]">
          Assine gratuitamente a newsletter e receba nossos estudos bíblicos no seu e-mail.
        </p>
        <NewsletterForm source="about" />
      </section>
    </div>
  );
}
