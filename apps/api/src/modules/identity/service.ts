import type { otpSendRequest, otpVerifyRequest } from '@madar/contracts';
import { render } from '@madar/messaging';
import type { z } from 'zod';
import type { RequestInfo, Services, Surface } from '../../context';
import type { AuthService, Database, Session } from '../../gateways/ports';
import { costOf } from '../../channels';
import { ApiError } from '../../lib/api-error';
import { hmacHex, randomCode } from '../../lib/crypto';
import { expectOk, type Outcome } from '../../lib/outcome';
import { finishSend } from '../messages/service';

export interface Caller extends RequestInfo {
  services: Services;
  surface: Surface;
  db: Database;
  auth: AuthService;
}

const PURPOSE = { public: 'customer_login', staff: 'staff_login' } as const;

/** Staff codes can be requested only from the staff site, and customer codes only from the public one. */
function requirePurpose(caller: Caller, purpose: string) {
  if (PURPOSE[caller.surface] !== purpose) throw new ApiError('FORBIDDEN');
}

/** Binds the code to its challenge, purpose and phone, so it is worthless anywhere else. */
export const codeHmac = (key: string, id: string, purpose: string, phone: string, code: string) =>
  hmacHex(key, `otp:${id}:${purpose}:${phone}:${code}`);

export async function sendCode(
  caller: Caller,
  input: z.output<typeof otpSendRequest>,
  deviceId: string,
  afterResponse: (work: Promise<unknown>) => void,
) {
  requirePurpose(caller, input.purpose);
  return issueCode(caller, { ...input, bound: input.purpose }, deviceId, afterResponse);
}

/** `bound` is what the code is good for. It is part of the HMAC, so a code answers nothing else. */
export async function issueCode(
  caller: Caller,
  input: {
    purpose: 'customer_login' | 'staff_login' | 'representation';
    bound: string;
    phone: string;
    privacyVersionId?: string | undefined;
  },
  deviceId: string,
  afterResponse: (work: Promise<unknown>) => void,
) {
  const { env, channels, log } = caller.services;
  // WhatsApp only (D-43). An email would not prove who holds this phone.
  const challengeId = crypto.randomUUID();
  const code = randomCode();

  const issued = expectOk(
    await caller.db.asService<Outcome<{ deliver: boolean; expiresAt: string }>>('issue_otp', {
      p_challenge_id: challengeId,
      p_purpose: input.purpose,
      p_phone: input.phone,
      p_code_hmac: await codeHmac(env.OTP_HMAC_KEY, challengeId, input.bound, input.phone, code),
      p_key_id: env.OTP_HMAC_KEY_ID,
      p_device_hash: await hmacHex(env.OTP_HMAC_KEY, `device:${deviceId}`),
      p_ip_hash: await hmacHex(env.OTP_HMAC_KEY, `ip:${caller.clientIp ?? 'unknown'}`),
      p_channel: 'whatsapp',
      p_cost_piastres: costOf('whatsapp', env),
      p_privacy_version_id: input.privacyVersionId ?? null,
    }),
  );

  // Sent after the reply: waiting only for real numbers would reveal which numbers are staff.
  if (issued.deliver) {
    const send = async () => {
      const content = render('login_code', 'whatsapp', { code });
      const result = await channels.whatsapp.send({ id: challengeId, to: input.phone, content });
      if (result.status !== 'accepted') {
        // Never tried again: the person can ask for a new code, and this one is already forgotten.
        log('error', 'otp.send_failed', { requestId: caller.requestId, reason: result.reason });
      }
      await finishSend(caller.db, challengeId, result);
    };
    afterResponse(
      send().catch((error: unknown) =>
        log('error', 'otp.send_failed', { requestId: caller.requestId, reason: error }),
      ),
    );
  }
  return { challengeId, expiresAt: issued.expiresAt };
}

export async function verifyCode(caller: Caller, input: z.output<typeof otpVerifyRequest>) {
  requirePurpose(caller, input.purpose);
  const { OTP_HMAC_KEY } = caller.services.env;
  const { challengeId, purpose, phone, code } = input;
  const { accountId, loginKey } = expectOk(
    await caller.db.asService<Outcome<{ accountId: string; loginKey: string }>>(
      'verify_login_otp',
      {
        p_challenge_id: challengeId,
        p_purpose: purpose,
        p_phone: phone,
        p_code_hmac: await codeHmac(OTP_HMAC_KEY, challengeId, purpose, phone, code),
      },
    ),
  );

  const session = await caller.auth.openSession(loginKey);
  const link = await caller.db.asService<{ authUserId: string | null }>('link_auth_user', {
    p_account_id: accountId,
    p_login_key: loginKey,
    p_auth_user_id: session.authUserId,
  });
  if (link.authUserId !== session.authUserId) {
    await caller.auth.signOut(session.accessToken);
    // The account was closed or its login was reset between the code and this step.
    if (!link.authUserId) throw new ApiError('OTP_EXPIRED');
    throw new Error('The login service returned a user that belongs to another account');
  }

  if (caller.surface === 'public') return { session, next: 'done' as const };
  const factors = await caller.auth.listTotpFactors(session.accessToken);
  return {
    session,
    next: factors.some((f) => f.verified) ? ('totp' as const) : ('totp_setup' as const),
  };
}

/** Offered only while the person has no working authenticator. Replacing one needs a second executive. */
export async function startTotpSetup(caller: Caller, session: Session) {
  await requireStaff(caller, session);
  const factors = await caller.auth.listTotpFactors(session.accessToken);
  if (factors.some((f) => f.verified)) throw new ApiError('FORBIDDEN');
  return caller.auth.enrolTotp(session);
}

export async function verifyTotp(
  caller: Caller,
  session: Session,
  code: string,
  setupFactor?: string,
) {
  await requireStaff(caller, session);
  const factors = await caller.auth.listTotpFactors(session.accessToken);
  // Once an authenticator works, a factor named by the browser is ignored.
  const factorId =
    factors.find((f) => f.verified)?.id ?? factors.find((f) => f.id === setupFactor)?.id;
  if (!factorId) throw new ApiError('TOTP_INVALID');

  expectOk(await caller.db.asUser<Outcome<object>>(session.accessToken, 'begin_second_factor'));
  const raised = await caller.auth.verifyTotp(session, factorId, code);
  if (!raised) throw new ApiError('TOTP_INVALID');
  expectOk(await caller.db.asUser<Outcome<object>>(raised.accessToken, 'complete_second_factor'));
  return raised;
}

export async function readMe(caller: Caller, session: Session) {
  const profile = await caller.db.asUser<{ kind: string } | null>(session.accessToken, 'me');
  // Null: the account was disabled, or the person was deactivated.
  if (!profile) throw new ApiError('UNAUTHENTICATED');
  return profile;
}

async function requireStaff(caller: Caller, session: Session) {
  if (caller.surface !== 'staff') throw new ApiError('FORBIDDEN');
  const profile = await readMe(caller, session);
  if (profile.kind !== 'staff') throw new ApiError('FORBIDDEN');
}
