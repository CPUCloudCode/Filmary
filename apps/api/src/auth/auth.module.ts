import {
  Module,
  Controller,
  Get,
  Delete,
  Post,
  Put,
  Req,
  Res,
  Body,
  HttpCode,
  Inject,
  Param,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { SessionlessWrite } from './session-write.guard.js';
@ApiTags('Identity')
@Controller('auth')
class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  @Get('login') login(@Req() req: Request, @Res() res: Response) {
    return this.auth.login(req, res);
  }
  /** Starts Keycloak's own, user-confirmed "delete account" action for the sign-in identity. */
  @Get('delete-login') deleteLogin(@Req() req: Request, @Res() res: Response) {
    return this.auth.deleteLogin(req, res);
  }
  @Get('staff-verify') staffVerify(@Req() req: Request, @Res() res: Response) {
    return this.auth.staffVerify(req, res);
  }
  @Get('suspension') suspension(@Req() req: Request) {
    return this.auth.suspension(req);
  }
  /** Former link to Keycloak's account console; sign-in security now lives in the app. */
  @Get('account') account(@Res() res: Response) {
    res.redirect('/settings?section=account');
  }
  /** Stored sign-in methods (password, authenticator app, passkeys, recovery codes). */
  @Get('security') security(@Req() req: Request) {
    return this.auth.security(req);
  }
  @Post('security/providers/:provider') @HttpCode(200) prepareLoginLink(
    @Req() req: Request,
    @Param('provider') provider: string,
  ) {
    return this.auth.prepareLoginLink(req, provider);
  }
  @Delete('security/providers/:provider') unlinkLoginProvider(
    @Req() req: Request,
    @Param('provider') provider: string,
  ) {
    return this.auth.unlinkLoginProvider(req, provider);
  }
  /** Renames a passkey, security key or authenticator app. */
  @Put('security/credentials/:id/label') renameCredential(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.auth.renameCredential(req, id, body);
  }
  /** Starts one self-service step as Keycloak's own application-initiated action. */
  @Get('security/:step') securityAction(
    @Req() req: Request,
    @Res() res: Response,
    @Param('step') step: string,
  ) {
    return this.auth.securityAction(req, res, step);
  }
  @Get('callback') async callback(@Req() req: Request, @Res() res: Response) {
    try {
      return await this.auth.callback(req, res);
    } catch (error) {
      if (!(error instanceof UnauthorizedException) || !req.get('accept')?.includes('text/html'))
        throw error;
      // Email verification can finish in another tab/browser. Never accept an unbound or
      // reused code: keep an existing session, or offer a fresh state/nonce/PKCE flow.
      return res.redirect(
        (await this.auth.session(req))
          ? this.auth.env.AUTH_COOKIE_NAMESPACE === 'support'
            ? '/tickets'
            : '/settings'
          : '/auth/continue',
      );
    }
  }
  /** Native shells: redeems the one-time sign-in code inside the app's WebView. */
  @SessionlessWrite()
  @Post('app/exchange')
  @HttpCode(200)
  exchangeApp(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    return this.auth.exchangeAppHandoff(req, res, body);
  }
  /** Profile picture for the sign-in page, bound to the last sign-in on this device. */
  @Get('device-avatar') deviceAvatar(@Req() req: Request, @Res() res: Response) {
    return this.auth.deviceAvatar(req, res);
  }
  @Get('session') session(@Req() req: Request) {
    return this.auth.publicSession(req);
  }
  @Post('logout') @HttpCode(200) logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logout(req, res);
  }
  @SessionlessWrite()
  @Post('backchannel')
  @HttpCode(204)
  async backchannel(@Body('logout_token') token: unknown) {
    await this.auth.backchannel(token);
  }
}
@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
