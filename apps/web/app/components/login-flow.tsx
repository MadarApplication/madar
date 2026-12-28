'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  egyptianMobile,
  otpSendResponse,
  otpVerifyResponse,
  referenceResponse,
  sixDigits,
  totpSetupResponse,
} from '@madar/contracts';
import { Button, Checkbox, CodeField, Ltr, Notice, PhoneField } from '@madar/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, ApiFailure } from '../lib/api';

const done = z.object({ done: z.literal(true) });
const RESEND_AFTER_SECONDS = 60;

type Step =
  | { name: 'phone' }
  | { name: 'code'; phone: string; challengeId: string }
  | { name: 'totp' | 'totp_setup' };

/** Phone, then code, then an authenticator code for staff. Used by both sites. */
export function LoginFlow({ site, afterLogin }: { site: 'public' | 'staff'; afterLogin: string }) {
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const finish = () => window.location.assign(afterLogin);

  switch (step.name) {
    case 'phone':
      return (
        <PhoneStep
          site={site}
          onSent={(phone, challengeId) => setStep({ name: 'code', phone, challengeId })}
        />
      );
    case 'code':
      return (
        <CodeStep
          {...step}
          site={site}
          onRestart={() => setStep({ name: 'phone' })}
          onDone={(next) => (next === 'done' ? finish() : setStep({ name: next }))}
        />
      );
    case 'totp':
      return <TotpStep onDone={finish} />;
    case 'totp_setup':
      return <TotpSetupStep onDone={finish} />;
  }
}

const purposeOf = (site: 'public' | 'staff') =>
  site === 'staff' ? 'staff_login' : 'customer_login';

function Failure({ error }: { error: Error | null }) {
  if (!error) return null;
  // Field errors are already shown beside the field.
  if (error instanceof ApiFailure && Object.keys(error.fields).length > 0) return null;
  return <Notice tone="danger" title={error.message} />;
}

function StepFrame({
  title,
  children,
  intro,
}: {
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    // Keyed by its title, so that every new step slides in.
    <div key={title} className="animate-step-in">
      <h1 className="text-display font-bold text-action">{title}</h1>
      <div className="pt-1 pb-8 text-muted">{intro}</div>
      {children}
    </div>
  );
}

function PhoneStep({
  site,
  onSent,
}: {
  site: 'public' | 'staff';
  onSent: (phone: string, challengeId: string) => void;
}) {
  const isPublic = site === 'public';
  const reference = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
    enabled: isPublic,
  });
  const privacyVersionId = reference.data?.privacyVersionId ?? undefined;
  const form = useForm({
    resolver: zodResolver(
      z.object({
        phone: egyptianMobile,
        consent: z.boolean().refine((v) => v || !isPublic, 'لازم توافق عشان نقدر نحفظ رقمك'),
      }),
    ),
    defaultValues: { phone: '', consent: false },
  });
  const send = useMutation({
    mutationFn: ({ phone }: { phone: string }) =>
      api('POST', '/otp/send', otpSendResponse, {
        purpose: purposeOf(site),
        phone,
        privacyVersionId,
      }),
    onSuccess: ({ challengeId }, { phone }) => onSent(phone, challengeId),
  });

  if (isPublic && reference.isSuccess && !privacyVersionId) {
    return (
      <StepFrame title="تسجيل الدخول" intro="الدخول لسه مش متاح.">
        <Notice tone="warning" title="سياسة الخصوصية لسه مااتنشرتش">
          مش هنسجّل أي رقم موبايل قبل ما تتنشر.
        </Notice>
      </StepFrame>
    );
  }
  return (
    <StepFrame
      title={isPublic ? 'تسجيل الدخول' : 'دخول فريق مدار'}
      intro={isPublic ? 'هنبعتلك كود على موبايلك. مفيش كلمة سر.' : 'استخدم رقم الشغل المسجّل باسمك.'}
    >
      <form
        noValidate
        onSubmit={(e) => void form.handleSubmit((v) => send.mutate(v))(e)}
        className="flex flex-col gap-4"
      >
        <PhoneField
          label="رقم الموبايل"
          error={form.formState.errors.phone?.message}
          {...form.register('phone')}
        />
        {isPublic && (
          <Checkbox
            error={form.formState.errors.consent?.message}
            label={
              <>
                موافق على{' '}
                <a
                  href="/legal/privacy"
                  target="_blank"
                  className="font-semibold text-action underline"
                >
                  سياسة الخصوصية
                </a>
              </>
            }
            {...form.register('consent')}
          />
        )}
        <Failure error={send.error ?? reference.error} />
        <Button
          type="submit"
          variant="next"
          loading={send.isPending}
          disabled={isPublic && !privacyVersionId}
        >
          ابعت الكود
        </Button>
      </form>
    </StepFrame>
  );
}

function CodeStep({
  site,
  phone,
  challengeId: firstChallenge,
  onDone,
  onRestart,
}: {
  site: 'public' | 'staff';
  phone: string;
  challengeId: string;
  onDone: (next: 'done' | 'totp' | 'totp_setup') => void;
  onRestart: () => void;
}) {
  const [challengeId, setChallengeId] = useState(firstChallenge);
  const [wait, setWait] = useState(RESEND_AFTER_SECONDS);
  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const purpose = purposeOf(site);
  const verify = useMutation({
    mutationFn: (code: string) =>
      api('POST', '/otp/verify', otpVerifyResponse, { purpose, phone, challengeId, code }),
    onSuccess: ({ next }) => onDone(next),
  });
  const resend = useMutation({
    mutationFn: async () => {
      const { privacyVersionId } = await api('GET', '/reference', referenceResponse);
      return api('POST', '/otp/send', otpSendResponse, {
        purpose,
        phone,
        ...(site === 'public' && { privacyVersionId }),
      });
    },
    onSuccess: (sent) => {
      setChallengeId(sent.challengeId);
      setWait(RESEND_AFTER_SECONDS);
      verify.reset();
    },
  });

  return (
    <StepFrame
      title="اكتب الكود"
      intro={
        <>
          لو الرقم <Ltr>{phone}</Ltr> مسجّل، هيوصله كود من 6 أرقام صالح 5 دقايق.
        </>
      }
    >
      <CodeForm label="الكود" mutation={verify} submitLabel="دخول" />
      <div className="flex flex-wrap gap-2 pt-4">
        <Button
          variant="quiet"
          loading={resend.isPending}
          disabled={wait > 0}
          onClick={() => resend.mutate()}
        >
          {wait > 0 ? (
            <span>
              ابعت كود جديد بعد <span className="tabular">{wait}</span> ث
            </span>
          ) : (
            'ابعت كود جديد'
          )}
        </Button>
        <Button variant="quiet" onClick={onRestart}>
          غيّر الرقم
        </Button>
      </div>
      <Failure error={resend.error} />
    </StepFrame>
  );
}

interface CodeMutation {
  mutate: (code: string) => void;
  isPending: boolean;
  error: Error | null;
}

function CodeForm({
  label,
  mutation,
  submitLabel,
}: {
  label: string;
  mutation: CodeMutation;
  submitLabel: string;
}) {
  const form = useForm({
    resolver: zodResolver(z.object({ code: sixDigits })),
    defaultValues: { code: '' },
  });
  const wrong = mutation.error instanceof ApiFailure && /^(OTP|TOTP)_/.test(mutation.error.code);
  return (
    <form
      noValidate
      onSubmit={(e) => void form.handleSubmit((v) => mutation.mutate(v.code))(e)}
      className="flex flex-col gap-4"
    >
      <CodeField
        label={label}
        // The person just asked for this code, so typing it is the only thing left to do.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        error={form.formState.errors.code?.message ?? (wrong ? mutation.error?.message : undefined)}
        {...form.register('code')}
      />
      {!wrong && <Failure error={mutation.error} />}
      <Button type="submit" variant="next" loading={mutation.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}

function useTotp(onDone: () => void, factorId?: string) {
  return useMutation({
    mutationFn: (code: string) => api('POST', '/staff/session/totp', done, { code, factorId }),
    onSuccess: onDone,
  });
}

function TotpStep({ onDone }: { onDone: () => void }) {
  return (
    <StepFrame
      title="كود تطبيق المصادقة"
      intro="افتح التطبيق على موبايلك واكتب الكود الظاهر جنب «Madar»."
    >
      <CodeForm label="كود التطبيق" mutation={useTotp(onDone)} submitLabel="دخول" />
    </StepFrame>
  );
}

function TotpSetupStep({ onDone }: { onDone: () => void }) {
  const setup = useMutation({
    mutationFn: () => api('POST', '/staff/session/totp/setup', totpSetupResponse),
  });
  const verify = useTotp(onDone, setup.data?.factorId);
  return (
    <StepFrame
      title="ضيف تطبيق المصادقة"
      intro="بتعمل الخطوة دي مرة واحدة. هتحتاج تطبيق زي Google Authenticator أو Microsoft Authenticator."
    >
      {!setup.data ? (
        <div className="flex flex-col gap-4">
          <Failure error={setup.error} />
          <Button variant="next" loading={setup.isPending} onClick={() => setup.mutate()}>
            التطبيق عندي، نكمّل
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            {/* A data URI from our own API: there is nothing for an image optimizer to do. */}
            <img
              src={setup.data.qrCode}
              alt="كود QR لإضافة مدار في التطبيق"
              width={176}
              height={176}
            />
            <p>صوّر الكود من التطبيق. لو بتستخدم نفس الموبايل، اكتب المفتاح ده في التطبيق:</p>
            <Ltr className="rounded-control bg-sunken px-3 py-2 font-semibold break-all select-all">
              {setup.data.secret}
            </Ltr>
          </div>
          <CodeForm label="الكود اللي ظهر في التطبيق" mutation={verify} submitLabel="تأكيد ودخول" />
        </div>
      )}
    </StepFrame>
  );
}
