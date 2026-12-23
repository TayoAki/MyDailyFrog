import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';

/** An error whose message is written for the person using the app. */
export class Refusal extends Error {
  constructor(
    public status: ContentfulStatusCode,
    message: string,
    public code = 'refused',
  ) {
    super(message);
  }
}

export const notFound = (what = 'That') => new Refusal(404, `${what} could not be found.`, 'not_found');

export async function readJson<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new Refusal(400, 'The request was not valid JSON.', 'bad_request');
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join('.')})` : '';
    throw new Refusal(400, `${issue?.message ?? 'The request was not valid.'}${where}`, 'bad_request');
  }
  return result.data;
}
