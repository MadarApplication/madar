import { createRoute } from '@hono/zod-openapi';
import { type AuditPage, auditPage, auditQuery } from '@madar/contracts';
import { createRouter, reply, responses } from '../../lib/openapi';
import { runAsUser } from '../../lib/outcome';

/** Reading only. No route writes or deletes an entry, and the database would refuse it (BR-37). */
export const auditRoutes = createRouter().openapi(
  createRoute({
    method: 'get',
    path: '/audit',
    summary: 'The audit log, newest first',
    request: { query: auditQuery },
    responses: responses(auditPage, 'One page. Send `nextBefore` as `before` for the next one.'),
  }),
  async (c) => {
    const { before, limit, since, actor, recordType, recordId, result } = c.req.valid('query');
    const page = await runAsUser<AuditPage>(c, 'list_audit', {
      p_before: before ?? null,
      p_limit: limit,
      p_since: since ?? null,
      p_actor: actor ?? null,
      p_record_type: recordType ?? null,
      p_record_id: recordId ?? null,
      p_result: result ?? null,
    });
    return reply(c, auditPage, page);
  },
);
