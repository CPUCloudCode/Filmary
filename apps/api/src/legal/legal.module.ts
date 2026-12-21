import { Controller, Get, Inject, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { LegalInfo } from '@taleshelf/contracts';
import { ENV, type Environment } from '../platform.js';

/** Public operator details for the privacy policy; nothing here is secret. */
@ApiTags('Legal')
@Controller('legal')
class LegalController {
  constructor(@Inject(ENV) private readonly env: Environment) {}
  @Get()
  info(): LegalInfo {
    const name = this.env.LEGAL_NAME || null;
    const address = this.env.LEGAL_ADDRESS.split('|')
      .map((line) => line.trim())
      .filter(Boolean);
    const email = this.env.LEGAL_EMAIL || null;
    return { configured: !!name && address.length > 0 && !!email, name, address, email };
  }
}

@Module({ controllers: [LegalController] })
export class LegalModule {}
