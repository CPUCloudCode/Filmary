import { SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthService } from './auth.service.js';

const SESSIONLESS_WRITE = Symbol('SESSIONLESS_WRITE');
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Machine, capability and anonymous endpoints supply their own validation. */
export const SessionlessWrite = () => SetMetadata(SESSIONLESS_WRITE, true);

export class SessionWriteGuard implements CanActivate {
  constructor(
    private readonly auth: Pick<AuthService, 'require'>,
    private readonly reflector = new Reflector(),
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (
      !READ_METHODS.has(request.method) &&
      !this.reflector.get<boolean>(SESSIONLESS_WRITE, context.getHandler())
    ) {
      await this.auth.require(request);
    }
    return true;
  }
}
