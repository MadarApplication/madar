'use client';
import type { DealStage } from '@madar/contracts';
import { StatusTag, type Tone } from '@madar/ui';
import { useWords } from '../i18n/words';

const TONES: Record<DealStage, Tone> = {
  preliminary: 'info',
  documentation: 'warning',
  completed: 'success',
  not_completed: 'neutral',
  cancelled: 'neutral',
};

export function DealStageTag({ stage }: { stage: DealStage }) {
  const { deals: words } = useWords();
  return <StatusTag tone={TONES[stage]}>{words.stages[stage]}</StatusTag>;
}
