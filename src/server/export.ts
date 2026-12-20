import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

export function htmlToMarkdown(html: string): string {
  if (!html) return '';
  return turndown.turndown(html);
}

export function studyToMarkdownExport(study: {
  studyNumber: number | null;
  title: string;
  subtitle: string;
  excerpt: string;
  slug: string;
  authorName: string;
  bibleReference: string;
  publishDateSp: string;
  readingTimeMinutes: number;
  truthOfTheDay: string;
  contentHtml: string;
  status: string;
  isDemo: boolean;
  tags: string[];
}): string {
  const frontmatter = [
    '---',
    `titulo: ${JSON.stringify(study.title)}`,
    study.subtitle ? `subtitulo: ${JSON.stringify(study.subtitle)}` : null,
    `slug: ${JSON.stringify(study.slug)}`,
    study.studyNumber ? `numero_estudo: ${study.studyNumber}` : null,
    `referencia: ${JSON.stringify(study.bibleReference)}`,
    `autor: ${JSON.stringify(study.authorName)}`,
    `data: ${JSON.stringify(study.publishDateSp)}`,
    `tempo_leitura_min: ${study.readingTimeMinutes}`,
    `status: ${JSON.stringify(study.status)}`,
    `demonstrativo: ${study.isDemo}`,
    study.tags.length > 0 ? `tags: [${study.tags.map((t) => JSON.stringify(t)).join(', ')}]` : null,
    `resumo: ${JSON.stringify(study.excerpt)}`,
    study.truthOfTheDay ? `verdade_do_dia: ${JSON.stringify(study.truthOfTheDay)}` : null,
    '---',
    '',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const body = htmlToMarkdown(study.contentHtml);
  return `${frontmatter}# ${study.title}\n\n${body}\n`;
}

/** Neutralizes spreadsheet formula injection (=, +, -, @, \t, \r) before CSV serialization. */
export function csvEscapeCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function subscribersToCsv(
  rows: Array<{
    email: string;
    firstName: string;
    status: string;
    suppressedReason: string;
    confirmedAt: Date | string | null;
    unsubscribedAt: Date | string | null;
    createdAt: Date | string;
  }>,
): string {
  const header = ['email', 'primeiro_nome', 'status', 'motivo_supressao', 'confirmado_em', 'descadastrado_em', 'inscrito_em']
    .map(csvEscapeCell)
    .join(',');
  const lines = rows.map((r) =>
    [
      r.email,
      r.firstName,
      r.status,
      r.suppressedReason,
      r.confirmedAt ? new Date(r.confirmedAt).toISOString() : '',
      r.unsubscribedAt ? new Date(r.unsubscribedAt).toISOString() : '',
      r.createdAt ? new Date(r.createdAt).toISOString() : '',
    ]
      .map(csvEscapeCell)
      .join(','),
  );
  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}
