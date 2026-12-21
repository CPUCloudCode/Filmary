import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { z } from 'zod';
import { ENV, type Environment } from '../platform.js';
import { SessionlessWrite } from '../auth/session-write.guard.js';
import { TraktAuthError, traktToken, TraktUserClient } from './trakt-client.js';

const codeExchange = z.object({
  client_id: z.string().min(1).max(200),
  grant_type: z.literal('authorization_code'),
  code: z.string().min(1).max(2048),
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  redirect_uri: z.string().url(),
});

// Keycloak's generic OAuth broker sends client_secret even for public clients, and only adds
// Authorization to userinfo requests. This private adapter supplies Trakt's required headers
// and exact PKCE exchange. Neither route is exposed by the app or support gateway.
@ApiExcludeController()
@Controller('internal/identity/trakt')
export class TraktLoginController {
  constructor(@Inject(ENV) private readonly env: Environment) {}

  private client() {
    if (!this.env.TRAKT_LOGIN_CLIENT_ID) throw new NotFoundException();
    return { id: this.env.TRAKT_LOGIN_CLIENT_ID, secret: this.env.TRAKT_LOGIN_CLIENT_SECRET };
  }

  @SessionlessWrite()
  @Post('token')
  @HttpCode(200)
  async exchange(@Body() body: unknown) {
    const client = this.client();
    const parsed = codeExchange.safeParse(body);
    if (
      !parsed.success ||
      parsed.data.client_id !== client.id ||
      parsed.data.redirect_uri !== this.env.OIDC_ISSUER + '/broker/trakt/endpoint'
    )
      throw new UnauthorizedException('Ungültige Trakt-Anmeldung.');
    try {
      const tokens = await traktToken(
        client,
        {
          grant_type: parsed.data.grant_type,
          code: parsed.data.code,
          code_verifier: parsed.data.code_verifier,
          redirect_uri: parsed.data.redirect_uri,
        },
        (url, init) => fetch(url, { ...init, redirect: 'error' }),
      );
      return {
        access_token: tokens.accessToken,
        token_type: 'Bearer',
        expires_in: Math.max(0, Math.floor((tokens.expiresAt.getTime() - Date.now()) / 1000)),
      };
    } catch (error) {
      if (error instanceof TraktAuthError)
        throw new UnauthorizedException('Ungültige Trakt-Anmeldung.');
      throw new ServiceUnavailableException('Trakt ist derzeit nicht erreichbar.');
    }
  }

  @Get('userinfo')
  async userinfo(@Headers('authorization') authorization: string | undefined) {
    const client = this.client();
    const match = /^Bearer ([A-Za-z0-9._~+/-]{1,2048}=*)$/i.exec(authorization ?? '');
    if (!match) throw new UnauthorizedException('Ungültige Trakt-Anmeldung.');
    try {
      const profile = await new TraktUserClient(client.id, match[1]!, (url, init) =>
        fetch(url, { ...init, redirect: 'error' }),
      ).me(true);
      return { sub: profile.id.toLowerCase(), preferred_username: profile.username };
    } catch (error) {
      if (error instanceof TraktAuthError)
        throw new UnauthorizedException('Ungültige Trakt-Anmeldung.');
      throw new ServiceUnavailableException('Trakt ist derzeit nicht erreichbar.');
    }
  }
}
