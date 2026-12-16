import { AuthorizationDeniedError } from '@nocobase/authorization/core';
import type { AuthorizationContext } from '@nocobase/app-plugin-authorization/server';
import {
  apiErrorResponses,
  dataResponse,
  describeRoute,
} from '@nocobase/app-server/router';
import { z } from 'zod';

export const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().regex(/^\\d{13}\\.[0-9a-f-]{36}$/i),
});

export function allowServerGeneratedUpdateFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const updatePolicy = policy as {
    update?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!updatePolicy.update) {
    throw new Error('The CRM update policy is missing its field permissions.');
  }
  if (updatePolicy.update === true) return updatePolicy;
  return {
    ...updatePolicy,
    update: {
      ...updatePolicy.update,
      scope: updatePolicy.update.scope ?? true,
      fields: [...new Set([...(updatePolicy.update.fields ?? []), ...fields])],
    },
  };
}

export function crmRouteInfo(
  operationId: string,
  summary: string,
  responseSchema: z.ZodType = z.unknown(),
  agentReadOptOut?: string,
) {
  return describeRoute({
    tags: ['CRM'],
    summary,
    operationId,
    security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
    ...(agentReadOptOut ? { 'x-agent-read-opt-out': agentReadOptOut } : {}),
    responses: {
      200: dataResponse(responseSchema),
      ...apiErrorResponses,
    },
  });
}


export const denied = (decision: { effect: string }): AuthorizationDeniedError =>
  new AuthorizationDeniedError(decision as never);

export function relationId(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string'
  ) {
    return value.id;
  }
  return null;
}

export async function requirePolicies(
  authorization: AuthorizationContext,
  resourceId: string,
  action: string,
  tables: readonly string[],
) {
  const decision = await authorization.authorize({
    resource: { type: 'composite', id: resourceId },
    action,
  });
  const policies = decision.conditions?.database;
  if (decision.effect === 'deny') throw denied(decision);
  for (const table of tables) {
    if (!policies?.[table]) throw denied(decision);
  }
  return { decision, policies: policies as Record<string, never> };
}

export function allowServerGeneratedCreateFields(
  policy: unknown,
  fields: readonly string[],
): unknown {
  const createPolicy = policy as {
    create?: true | { fields?: readonly string[]; scope?: unknown };
  };
  if (!createPolicy.create) {
    throw new Error('The CRM create policy is missing its field permissions.');
  }
  if (createPolicy.create === true) {
    return {
      ...createPolicy,
      read: { scope: true, fields: ['id'] },
      create: true,
    };
  }
  return {
    ...createPolicy,
    read: { scope: true, fields: ['id'] },
    create: {
      ...createPolicy.create,
      scope: createPolicy.create.scope ?? true,
      fields: [...new Set([...(createPolicy.create.fields ?? []), ...fields])],
    },
  };
}
/** Read the authenticated application user ID from a signed-in route context. */
export const signedInId = (c: {
  get(key: 'auth'): { user: { id: string } };
}): string => String(c.get('auth').user.id);
