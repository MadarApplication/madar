'use client';
import { ERRORS, myData, myPrivacy, type MyPrivacy } from '@madar/contracts';
import { Button, DateText, Dialog, Ltr, Notice, Panel, TooltipProvider } from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { api, ApiFailure } from '../lib/api';

const done = z.object({ done: z.literal(true) });
const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

function save(data: Record<string, unknown>) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'madar-my-data.json';
  link.click();
  URL.revokeObjectURL(url);
}

/** The person's own copy of their data, and the request to anonymise it. */
export function MyData() {
  const client = useQueryClient();
  const [asking, setAsking] = useState(false);
  const privacy = useQuery({
    queryKey: ['privacy'],
    queryFn: () => api('GET', '/me/privacy', myPrivacy),
  });
  const copy = useMutation({
    mutationFn: () => api('GET', '/me/data', myData),
    onSuccess: save,
  });
  const erase = useMutation({
    mutationFn: () => api('POST', '/me/erasure-request', done, {}),
    onSuccess: () => {
      setAsking(false);
      return client.invalidateQueries({ queryKey: ['privacy'] });
    },
  });
  const request = privacy.data?.request ?? null;
  return (
    <Panel title="بياناتي">
      <div className="flex flex-col gap-4 pb-3">
        <p className="text-muted">
          تقدر تنزّل نسخة من بياناتك، أو تطلب مسحها. النسخة مفيهاش ملاحظات فريق مدار، ولا بيانات أي
          شخص تاني، ولا سجلات الحماية والعمولة الداخلية.
        </p>
        {copy.error && <Notice tone="danger" title={message(copy.error)} />}
        {privacy.error && <Notice tone="danger" title={message(privacy.error)} />}
        {request && <Request request={request} />}
        <div className="flex flex-wrap gap-2">
          <Button loading={copy.isPending} onClick={() => copy.mutate()}>
            نزّل بياناتي
          </Button>
          {privacy.data && request?.state !== 'pending' && (
            /* The window's close button has a hint, which the public pages do not provide for. */
            <TooltipProvider>
              <Dialog
                open={asking}
                onOpenChange={(next) => {
                  setAsking(next);
                  if (next) erase.reset();
                }}
                trigger={<Button>اطلب مسح بياناتي</Button>}
                title="تطلب مسح بياناتك؟"
                description="فريق مدار هيراجع الطلب. لو اتقبل، حسابك هيتقفل واسمك ورقمك هيتشالوا من سجلات الشغل، ومفيش رجوع. سجلات الأدلة، زي الإقرارات والعقود وورق الهوية، هتفضل محتفظة بيهم لحد ما تتحدد مدة الاحتفاظ قانونيًا."
                footer={
                  <>
                    <Button
                      variant="primary"
                      loading={erase.isPending}
                      onClick={() => erase.mutate()}
                    >
                      ابعت الطلب
                    </Button>
                    <Button onClick={() => setAsking(false)}>رجوع</Button>
                  </>
                }
              >
                {erase.error && <Notice tone="danger" title={message(erase.error)} />}
              </Dialog>
            </TooltipProvider>
          )}
        </div>
      </div>
    </Panel>
  );
}

function Request({ request }: { request: NonNullable<MyPrivacy['request']> }) {
  if (request.state === 'erased') return null;
  return (
    <Notice
      tone={request.state === 'pending' ? 'info' : 'warning'}
      title={request.state === 'pending' ? 'طلب المسح مستني المراجعة' : 'طلب المسح اترفض'}
    >
      <p>
        <Ltr>{request.refNo}</Ltr> · <DateText value={request.requestedAt} as="date" />
      </p>
      {request.reason && <p>{request.reason}</p>}
    </Notice>
  );
}
