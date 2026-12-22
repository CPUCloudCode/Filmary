import { Controller, Get, Inject, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { LegalInfo, SocialLinks } from '@taleshelf/contracts';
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

/** Public profiles of this instance for the footer; only configured networks are listed. */
@ApiTags('Legal')
@Controller('site')
class SiteController {
  constructor(@Inject(ENV) private readonly env: Environment) {}
  @Get('social')
  social(): SocialLinks {
    const links: SocialLinks = {};
    if (this.env.SOCIAL_DISCORD_URL) links.discord = this.env.SOCIAL_DISCORD_URL;
    if (this.env.SOCIAL_GITHUB_URL) links.github = this.env.SOCIAL_GITHUB_URL;
    if (this.env.SOCIAL_REDDIT_URL) links.reddit = this.env.SOCIAL_REDDIT_URL;
    if (this.env.SOCIAL_BLUESKY_URL) links.bluesky = this.env.SOCIAL_BLUESKY_URL;
    if (this.env.SOCIAL_MASTODON_URL) links.mastodon = this.env.SOCIAL_MASTODON_URL;
    if (this.env.SOCIAL_INSTAGRAM_URL) links.instagram = this.env.SOCIAL_INSTAGRAM_URL;
    if (this.env.SOCIAL_YOUTUBE_URL) links.youtube = this.env.SOCIAL_YOUTUBE_URL;
    return links;
  }
}

@Module({ controllers: [LegalController, SiteController] })
export class LegalModule {}
