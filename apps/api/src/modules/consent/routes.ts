import { createRoute, z } from '@hono/zod-openapi';
import {
  brokerTermsRequest,
  consentChanged,
  endAgreementRequest,
  ownerCheckRequest,
  paperAgreementRequest,
  propertyConsent,
  recordAnswerRequest,
  representationRequest,
  sendConsentRequest,
} from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../../context';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

const params = z.object({ id: z.uuid() });
const agreementParams = params.extend({ agreementId: z.uuid() });
const termsParams = params.extend({ termsId: z.uuid() });
const changed = responses(consentChanged, 'Done');
const run = async (c: Context<AppContext>, fn: string, args: Record<string, unknown>) =>
  reply(c, consentChanged, await runAsUser<{ id: string }>(c, fn, args));

/** A percentage as typed, as the fraction the database keeps. Exact, without floating point. */
const fraction = (percent: string) => {
  const [whole = '', part = ''] = percent.split('.');
  const digits = `${whole.padStart(3, '0')}${part}`;
  return `${digits.slice(0, -part.length - 2)}.${digits.slice(-part.length - 2)}`;
};

export const consentRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/properties/{id}/consent',
      summary: 'Where the owner’s consent stands, with agreements and the broker (BR-70)',
      request: { params },
      responses: responses(propertyConsent, 'For staff only'),
    }),
    async (c) =>
      reply(
        c,
        propertyConsent,
        await runAsUser<z.input<typeof propertyConsent>>(c, 'property_consent', {
          p_property: c.req.valid('param').id,
        }),
      ),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/owner-consent/send',
      summary: 'Send the owner the terms by WhatsApp, to answer «موافق» (BR-69, D-21)',
      request: { params, ...jsonBody(sendConsentRequest) },
      responses: changed,
    }),
    (c) =>
      run(c, 'send_owner_consent', {
        p_property: c.req.valid('param').id,
        p_operation: c.req.valid('json').operation,
      }),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/owner-consent/record',
      summary: 'Write down a spoken agreement or a refused rate. No owner line (BR-70)',
      request: { params, ...jsonBody(recordAnswerRequest) },
      responses: changed,
    }),
    (c) => {
      const { operation, answer, note } = c.req.valid('json');
      return run(c, 'record_owner_answer', {
        p_property: c.req.valid('param').id,
        p_operation: operation,
        p_answer: answer,
        p_note: note,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/agreements',
      summary: 'Record a signed paper that was uploaded and scanned (BR-69)',
      request: { params, ...jsonBody(paperAgreementRequest) },
      responses: changed,
    }),
    (c) => {
      const { operation, documentId, rate, endsOn, allProperties } = c.req.valid('json');
      return run(c, 'record_paper_agreement', {
        p_property: c.req.valid('param').id,
        p_operation: operation,
        p_document: documentId,
        p_rate: operation === 'sale' ? fraction(rate) : rate,
        p_ends_on: endsOn,
        p_all_properties: allProperties,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/agreements/{agreementId}/end',
      summary: 'The owner took it back, or it was never valid (BR-71, D-01)',
      request: { params: agreementParams, ...jsonBody(endAgreementRequest) },
      responses: changed,
    }),
    (c) => {
      const { id, agreementId } = c.req.valid('param');
      const { kind, reason } = c.req.valid('json');
      return run(c, 'end_agreement', {
        p_property: id,
        p_agreement: agreementId,
        p_kind: kind,
        p_reason: reason,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/representations',
      summary: 'Ask the owner whether this broker acts for them (BR-35, D-07)',
      request: { params, ...jsonBody(representationRequest) },
      responses: changed,
    }),
    (c) => {
      const { name, phone, registrationNo } = c.req.valid('json');
      return run(c, 'send_representation', {
        p_property: c.req.valid('param').id,
        p_name: name,
        p_phone: phone,
        p_registration: registrationNo,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/broker-terms',
      summary: 'Record that the broker accepted the fee terms for a sale (BR-10)',
      request: { params, ...jsonBody(brokerTermsRequest) },
      responses: changed,
    }),
    (c) => {
      const { representationId, acceptedBy, evidence } = c.req.valid('json');
      return run(c, 'accept_broker_terms', {
        p_property: c.req.valid('param').id,
        p_representation: representationId,
        p_accepted_by: acceptedBy,
        p_evidence: evidence,
      });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/broker-terms/{termsId}/withdraw',
      summary: 'Withdraw a broker’s terms',
      request: { params: termsParams },
      responses: changed,
    }),
    (c) => {
      const { id, termsId } = c.req.valid('param');
      return run(c, 'withdraw_broker_terms', { p_property: id, p_terms: termsId });
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/properties/{id}/owner-checks',
      summary: 'A reviewer’s own call to the owner (T-07)',
      request: { params, ...jsonBody(ownerCheckRequest) },
      responses: changed,
    }),
    (c) => {
      const { confirmed, note } = c.req.valid('json');
      return run(c, 'record_owner_check', {
        p_property: c.req.valid('param').id,
        p_confirmed: confirmed,
        p_note: note,
      });
    },
  );
