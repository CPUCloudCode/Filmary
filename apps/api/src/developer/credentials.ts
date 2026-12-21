import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Request, Response } from 'express';

export const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const verifier = z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/);
export const clientId = z.uuid();
export const credential = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
export const matches = (left: string, right: string) =>
  left.length === right.length &&
  timingSafeEqual(Buffer.from(left, 'ascii'), Buffer.from(right, 'ascii'));

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status = 400,
    readonly challenge?: string,
  ) {
    super(code);
  }
}

export async function oauthResponse(res: Response, run: () => unknown) {
  try {
    const result = await run();
    if (!res.headersSent) return res.json(result);
  } catch (error) {
    if (!(error instanceof OAuthError)) throw error;
    if (error.challenge) res.setHeader('www-authenticate', error.challenge);
    return res.status(error.status).json({ error: error.code });
  }
}

export function clientCredentials(req: Request, body: Record<string, unknown>) {
  const authorization = req.get('authorization');
  if (!authorization) {
    if (body.client_secret !== undefined && typeof body.client_secret !== 'string')
      throw new OAuthError('invalid_request');
    return { id: body.client_id, secret: body.client_secret };
  }
  if (body.client_id !== undefined || body.client_secret !== undefined)
    throw new OAuthError('invalid_request');
  const basic = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(authorization)?.[1];
  if (basic) {
    const encoded = Buffer.from(basic, 'base64').toString('utf8');
    const separator = encoded.indexOf(':');
    if (separator > 0) {
      try {
        const decode = (value: string) => decodeURIComponent(value.replaceAll('+', ' '));
        return {
          id: decode(encoded.slice(0, separator)),
          secret: decode(encoded.slice(separator + 1)),
        };
      } catch {
        // A malformed Basic credential gets the same response as a rejected one.
      }
    }
  }
  throw new OAuthError('invalid_client', 401, 'Basic realm="TaleShelf OAuth"');
}
