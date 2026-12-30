import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ledgerQuerySchema,
  workspaceCreateSchema,
  workspaceUpdateSchema,
  type LedgerListResponse,
  type LedgerQuery,
  type MemberListResponse,
  type PlansResponse,
  type SubscriptionResponse,
  type WorkspaceCreateInput,
  type WorkspaceDetailDto,
  type WorkspaceSummaryDto,
  type WorkspaceUpdateInput,
  type WorkspaceUsageDto,
} from '@mfaa/contracts';
import { WorkspaceService, type RequestContext } from '@mfaa/core';

import { CurrentAuth, Public, RequestCtx, type AuthContextData } from '../../common/http';
import { ZodBody, ZodValidationPipe } from '../../common/zod.pipe';

@ApiTags('workspaces')
@Controller('v1/workspaces')
export class WorkspaceController {
  constructor(@Inject(WorkspaceService) private readonly workspaceService: WorkspaceService) {}

  @Get()
  async list(@CurrentAuth() auth: AuthContextData): Promise<WorkspaceSummaryDto[]> {
    return this.workspaceService.listForUser(auth.user.id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @ZodBody(workspaceCreateSchema) input: WorkspaceCreateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<WorkspaceDetailDto> {
    return this.workspaceService.create(auth.user.id, input, ctx);
  }

  @Get(':wid')
  async get(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<WorkspaceDetailDto> {
    return this.workspaceService.get(auth.user.id, workspaceId);
  }

  @Patch(':wid')
  async update(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @ZodBody(workspaceUpdateSchema) input: WorkspaceUpdateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<WorkspaceDetailDto> {
    return this.workspaceService.update(auth.user.id, workspaceId, input, ctx);
  }

  @Get(':wid/usage')
  async usage(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<WorkspaceUsageDto> {
    return this.workspaceService.getUsage(auth.user.id, workspaceId);
  }

  @Get(':wid/ledger')
  async ledger(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @Query(new ZodValidationPipe(ledgerQuerySchema)) query: LedgerQuery,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<LedgerListResponse> {
    return this.workspaceService.getLedger(auth.user.id, workspaceId, query);
  }

  @Get(':wid/members')
  async members(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<MemberListResponse> {
    return this.workspaceService.listMembers(auth.user.id, workspaceId);
  }

  @Get(':wid/subscription')
  async subscription(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<SubscriptionResponse> {
    return this.workspaceService.getSubscription(auth.user.id, workspaceId);
  }

  @Post(':wid/subscription/checkout')
  async checkout(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<never> {
    return this.workspaceService.checkout(auth.user.id, workspaceId, ctx);
  }
}

@ApiTags('plans')
@Controller('v1/plans')
export class PlansController {
  constructor(@Inject(WorkspaceService) private readonly workspaceService: WorkspaceService) {}

  @Public()
  @Get()
  async list(): Promise<PlansResponse> {
    return this.workspaceService.listPlans();
  }
}
