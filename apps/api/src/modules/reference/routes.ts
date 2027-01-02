import { createRoute, z } from '@hono/zod-openapi';
import {
  content,
  contentKind,
  issuePolicyRequest,
  policy,
  type propertyType,
  referenceResponse,
} from '@madar/contracts';
import { ApiError } from '../../lib/api-error';
import { createRouter, jsonBody, reply, responses } from '../../lib/openapi';
import { expectOk, type Outcome } from '../../lib/outcome';
import { requireSession } from '../../lib/session-cookies';

interface AreaRow {
  id: string;
  code: string;
  name_ar: string;
  industrial: boolean;
  commercial: boolean;
}
interface PropertyTypeRow {
  code: string;
  name_ar: string;
  segment: 'industrial' | 'commercial';
  position: number;
  measures: z.input<typeof propertyType>['measures'];
  specs: z.input<typeof propertyType>['specs'];
}
type Content = z.input<typeof content>;
const issued = z.object({ versionNo: z.number().int() });

export const referenceRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/reference',
      summary: 'Lists that every form needs',
      responses: responses(
        referenceResponse,
        'Active areas, property types and the current privacy text',
      ),
    }),
    async (c) => {
      const [areas, types, privacy] = await Promise.all([
        c.var.db.readPublic<AreaRow>('areas', 'id, code, name_ar, industrial, commercial'),
        c.var.db.readPublic<PropertyTypeRow>(
          'property_types',
          'code, name_ar, segment, position, measures, specs',
        ),
        c.var.db.asVisitor<Content | null>('content', { p_kind: 'privacy' }),
      ]);
      return reply(c, referenceResponse, {
        areas: areas.map(({ name_ar, ...area }) => ({ ...area, nameAr: name_ar })),
        propertyTypes: types
          .sort((a, b) => a.position - b.position)
          .map(({ name_ar, position: _position, ...type }) => ({ ...type, nameAr: name_ar })),
        privacyVersionId: privacy?.id ?? null,
        humanCheckSiteKey: c.var.services.env.TURNSTILE_SITE_KEY ?? null,
        portals: c.var.services.env.PORTALS === 'on',
      });
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/content/{kind}/{version}',
      summary: 'A legal text, exactly as published',
      request: {
        params: z.object({
          kind: contentKind,
          version: z.union([z.literal('current'), z.coerce.number().int().positive().max(100_000)]),
        }),
      },
      responses: responses(content, 'The text'),
    }),
    async (c) => {
      const { kind, version } = c.req.valid('param');
      const text = await c.var.db.asVisitor<Content | null>('content', {
        p_kind: kind,
        p_version_no: version === 'current' ? null : version,
      });
      if (!text) throw new ApiError('NOT_FOUND');
      return reply(c, content, text);
    },
  )
  .openapi(
    createRoute({
      method: 'get',
      path: '/policy/current',
      summary: 'Current rates and periods',
      responses: responses(policy, 'The policy in force'),
    }),
    async (c) => {
      const { accessToken } = requireSession(c);
      const current = await c.var.db.asUser<z.input<typeof policy> | null>(
        accessToken,
        'current_policy',
      );
      if (!current) throw new ApiError('UNAUTHENTICATED');
      return reply(c, policy, current);
    },
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/policy/versions',
      summary: 'Issue a new policy version. Existing deals keep theirs (BR-12).',
      request: jsonBody(issuePolicyRequest),
      responses: responses(issued, 'Issued'),
    }),
    async (c) => {
      const { values, reason, effectiveAt } = c.req.valid('json');
      const result = await c.var.db.asUser<Outcome<{ versionNo: number }>>(
        requireSession(c).accessToken,
        'issue_policy_version',
        { p_values: values, p_reason: reason, p_effective_at: effectiveAt ?? null },
      );
      return reply(c, issued, expectOk(result));
    },
  );
