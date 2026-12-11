import { Controller, Get, Param, Query, Req, Inject } from '@nestjs/common';
import { ApiTags, ApiQuery } from '@nestjs/swagger';
import type { Request } from 'express';
import { requestLanguage } from '../i18n.js';
import { CatalogService } from './catalog.service.js';

@ApiTags('People & companies')
@Controller()
export class PeopleController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}
  @Get('people')
  @ApiQuery({ name: 'q', required: true })
  @ApiQuery({ name: 'page', required: false, type: Number })
  searchPeople(@Req() req: Request, @Query() query: unknown) {
    return this.catalog.searchPeople(query, requestLanguage(req));
  }
  @Get('people/:id') person(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.person(id, requestLanguage(req));
  }
  @Get('people/:id/preview') preview(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.personPreview(id, requestLanguage(req));
  }
  @Get('companies/:id') company(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.company('COMPANY', id, requestLanguage(req));
  }
  @Get('networks/:id') network(@Req() req: Request, @Param('id') id: string) {
    return this.catalog.company('NETWORK', id, requestLanguage(req));
  }
}
