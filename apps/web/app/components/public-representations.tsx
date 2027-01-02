'use client';
import {
  type OwnerRepresentations,
  ownerRepresentations,
  representationAnswered,
  representationCode,
  toLatinDigits,
} from '@madar/contracts';
import { Button, formatDate, Notice, Panel, TextField } from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { message } from './public-owner-add';

/** The public site is in Arabic only (D-31). */
type Request = OwnerRepresentations['requests'][number];

export function useBrokerRequests() {
  return useQuery({
    queryKey: ['owner-representations'],
    queryFn: () => api('GET', '/owner/representations', ownerRepresentations),
  });
}

/** Brokers waiting for the owner's word (BR-35). Nothing is shown when none waits. */
export function BrokerRequests() {
  const { data, error } = useBrokerRequests();
  const [answered, setAnswered] = useState<boolean | null>(null);
  return (
    <>
      {error && <Notice tone="danger" title={message(error)} />}
      {answered !== null && (
        <Notice tone="success" title={answered ? 'سجّلنا موافقتك' : 'سجّلنا إنك مش موافق'} />
      )}
      {data?.requests.map((r) => (
        <BrokerRequest key={r.id} request={r} onAnswered={setAnswered} />
      ))}
    </>
  );
}

function BrokerRequest({
  request: r,
  onAnswered,
}: {
  request: Request;
  onAnswered: (agreed: boolean) => void;
}) {
  const client = useQueryClient();
  const [code, setCode] = useState('');
  const path = `/owner/representations/${r.id}`;
  const send = useMutation({
    mutationFn: () => api('POST', `${path}/code`, representationCode),
  });
  const answer = useMutation({
    mutationFn: (body: { agree: boolean; challengeId?: string; code?: string }) =>
      api('POST', `${path}/answer`, representationAnswered, body),
    onSuccess: (_, body) => onAnswered(body.agree),
    onSettled: () => client.invalidateQueries({ queryKey: ['owner-representations'] }),
  });
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    answer.mutate({
      agree: true,
      challengeId: send.data!.challengeId,
      code: toLatinDigits(code.trim()),
    });
  };
  const error = answer.error ?? send.error;
  return (
    <Panel title="طلب تمثيل من وسيط">
      <div id={`broker-${r.id}`} className="flex flex-col gap-3">
        <p>
          <span className="font-semibold">{r.brokerName}</span> بيعرض {r.property} على مدار. موافق؟
        </p>
        <p className="text-caption text-muted">
          <bdi dir="ltr">{r.refNo}</bdi> · {formatDate(r.at, 'ar')} · لو العقار مش بتاعك أو ماتعرفش
          الوسيط، اختار «مش موافق».
        </p>
        {error && <Notice tone="danger" title={message(error)} />}
        {send.data && (
          <form onSubmit={confirm} className="flex flex-col items-start gap-3">
            <TextField
              label="الكود اللي وصلك على واتساب"
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              required
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <Button type="submit" size="sm" variant="primary" loading={answer.isPending}>
              أكّد الموافقة
            </Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={send.data ? 'secondary' : 'primary'}
            loading={send.isPending}
            onClick={() => send.mutate()}
          >
            {send.data ? 'ابعت كود جديد' : 'موافق، ابعتلي كود'}
          </Button>
          <Button size="sm" onClick={() => answer.mutate({ agree: false })}>
            مش موافق
          </Button>
        </div>
      </div>
    </Panel>
  );
}
