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
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useFailureText, useFieldText, useWords } from '../i18n/words';
import { useHumanCheck } from './human-check';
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

const noChanges = () => () => undefined;
/** False until the page's code is running. */
const useIsReady = () =>
  useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );

const purposeOf = (site: 'public' | 'staff') =>
  site === 'staff' ? 'staff_login' : 'customer_login';

function Failure({ error }: { error: Error | null }) {
  const failureText = useFailureText();
  if (!error) return null;
  // Field errors are already shown beside the field.
  if (error instanceof ApiFailure && Object.keys(error.fields).length > 0) return null;
  return <Notice tone="danger" title={failureText(error)} />;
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
    // Keyed by its title, so that every new step is seen to arrive.
    <div key={title} className="animate-enter">
      <h1 className="text-title font-semibold text-balance">{title}</h1>
      <div className="pt-1 pb-6 text-muted">{intro}</div>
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
  const ready = useIsReady();
  const { login: words } = useWords();
  const fieldText = useFieldText();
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
        // The staff site does not ask.
        consent: z
          .boolean()
          .optional()
          .refine((v) => v || !isPublic, words.mustAgree),
      }),
    ),
    // No default values: they would wipe what someone on a slow phone has already typed.
  });
  const check = useHumanCheck(isPublic);
  const send = useMutation({
    mutationFn: ({ phone }: { phone: string }) =>
      api(
        'POST',
        '/otp/send',
        otpSendResponse,
        { purpose: purposeOf(site), phone, privacyVersionId },
        check.headers(),
      ),
    onSettled: check.reset,
    onSuccess: ({ challengeId }, { phone }) => onSent(phone, challengeId),
  });

  if (isPublic && reference.isSuccess && !privacyVersionId) {
    return (
      <StepFrame title={words.customerTitle} intro={words.closed}>
        <Notice tone="warning" title={words.noPrivacyTitle}>
          {words.noPrivacyText}
        </Notice>
      </StepFrame>
    );
  }
  return (
    <StepFrame
      title={isPublic ? words.customerTitle : words.staffTitle}
      intro={isPublic ? words.customerIntro : words.staffIntro}
    >
      <form
        noValidate
        onSubmit={(e) => void form.handleSubmit((v) => send.mutate(v))(e)}
        className="flex flex-col gap-4"
      >
        {/* Until then the browser would send the form by itself, and the phone number would end up
            in the address and in every log on the way. A first button that is off stops Enter. */}
        {!ready && <button type="submit" disabled hidden />}
        <PhoneField
          label={words.phone}
          error={fieldText(form.formState.errors.phone?.message)}
          {...form.register('phone')}
        />
        {isPublic && (
          <Checkbox
            error={form.formState.errors.consent?.message}
            label={
              <>
                {words.agreeTo}{' '}
                <a
                  href="/legal/privacy"
                  target="_blank"
                  className="font-medium text-accent-text underline"
                >
                  {words.privacy}
                </a>
              </>
            }
            {...form.register('consent')}
          />
        )}
        {check.widget}
        <Failure error={send.error ?? reference.error} />
        <Button
          type={ready ? 'submit' : 'button'}
          variant="primary"
          loading={send.isPending}
          disabled={isPublic && !privacyVersionId}
        >
          {words.send}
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
  const { login: words } = useWords();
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
  const check = useHumanCheck(site === 'public');
  const resend = useMutation({
    onSettled: check.reset,
    mutationFn: async () => {
      const { privacyVersionId } = await api('GET', '/reference', referenceResponse);
      return api(
        'POST',
        '/otp/send',
        otpSendResponse,
        { purpose, phone, ...(site === 'public' && { privacyVersionId }) },
        check.headers(),
      );
    },
    onSuccess: (sent) => {
      setChallengeId(sent.challengeId);
      setWait(RESEND_AFTER_SECONDS);
      verify.reset();
    },
  });

  return (
    <StepFrame
      title={words.codeTitle}
      intro={
        <>
          {words.sentBefore} <Ltr>{phone}</Ltr> {words.sentAfter}
        </>
      }
    >
      <CodeForm label={words.code} mutation={verify} submitLabel={words.enter} />
      {check.widget}
      <div className="flex flex-wrap gap-2 pt-4">
        <Button
          variant="quiet"
          loading={resend.isPending}
          disabled={wait > 0}
          onClick={() => resend.mutate()}
        >
          <span className="tabular">{wait > 0 ? words.resendIn(wait) : words.resend}</span>
        </Button>
        <Button variant="quiet" onClick={onRestart}>
          {words.otherNumber}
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
  const fieldText = useFieldText();
  const failureText = useFailureText();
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
        error={
          fieldText(form.formState.errors.code?.message) ??
          (wrong && mutation.error ? failureText(mutation.error) : undefined)
        }
        {...form.register('code')}
      />
      {!wrong && <Failure error={mutation.error} />}
      <Button type="submit" variant="primary" loading={mutation.isPending}>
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
  const { login: words } = useWords();
  return (
    <StepFrame title={words.appTitle} intro={words.appIntro}>
      <CodeForm label={words.appCode} mutation={useTotp(onDone)} submitLabel={words.enter} />
    </StepFrame>
  );
}

function TotpSetupStep({ onDone }: { onDone: () => void }) {
  const { login: words } = useWords();
  const setup = useMutation({
    mutationFn: () => api('POST', '/staff/session/totp/setup', totpSetupResponse),
  });
  const verify = useTotp(onDone, setup.data?.factorId);
  return (
    <StepFrame title={words.setupTitle} intro={words.setupIntro}>
      {!setup.data ? (
        <div className="flex flex-col gap-4">
          <Failure error={setup.error} />
          <Button variant="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
            {words.haveApp}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            {/* A data URI from our own API: there is nothing for an image optimizer to do. */}
            <img
              src={setup.data.qrCode}
              alt={words.qr}
              width={176}
              height={176}
              className="rounded-control"
            />
            <p>{words.scan}</p>
            <Ltr className="rounded-control bg-sunken px-3 py-2 font-medium break-all select-all">
              {setup.data.secret}
            </Ltr>
          </div>
          <CodeForm label={words.shownCode} mutation={verify} submitLabel={words.confirm} />
        </div>
      )}
    </StepFrame>
  );
}
