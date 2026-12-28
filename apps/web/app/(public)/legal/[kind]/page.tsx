import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { content } from '@madar/contracts';
import { LegalBody, LegalText } from '../../../components/legal-text';
import { readPublic } from '../../../lib/server-api';

const TITLES = { privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام' } as const;
type Kind = keyof typeof TITLES;
type Props = { params: Promise<{ kind: string }> };
// The page and its metadata share one request.
const readText = cache((kind: Kind) => readPublic(`/content/${kind}/current`, content));
const isKind = (kind: string): kind is Kind => Object.hasOwn(TITLES, kind);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  if (!isKind(kind)) return {};
  const text = await readText(kind);
  return { title: TITLES[kind], ...(text && { description: text.body.slice(0, 160) }) };
}

export default async function LegalPage({ params }: Props) {
  const { kind } = await params;
  if (!isKind(kind)) notFound();
  const text = await readText(kind);
  return (
    <article className="mx-auto max-w-3xl px-5 py-12 md:py-16 md:py-16">
      <h1 className="pb-8 text-title font-bold text-action">{TITLES[kind]}</h1>
      {text ? <LegalBody text={text} /> : <LegalText kind={kind} />}
    </article>
  );
}
