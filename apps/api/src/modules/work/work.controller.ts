import {
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  workListQuerySchema,
  workUpdateSchema,
  type WorkDeleteResponse,
  type WorkDetailDto,
  type WorkListQuery,
  type WorkListResponse,
  type WorkUpdateInput,
} from '@mfaa/contracts';
import { WorkService, type RequestContext } from '@mfaa/core';

import { CurrentAuth, RequestCtx, type AuthContextData } from '../../common/http';
import { ZodBody, ZodValidationPipe } from '../../common/zod.pipe';

@ApiTags('works')
@Controller('v1')
export class WorkController {
  constructor(@Inject(WorkService) private readonly workService: WorkService) {}

  /** 作品列表：按类型、收藏、来源工具、标题关键词筛选；游标分页 */
  @Get('workspaces/:wid/works')
  async list(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @Query(new ZodValidationPipe(workListQuerySchema)) query: WorkListQuery,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<WorkListResponse> {
    return this.workService.list(auth.user.id, workspaceId, query);
  }

  /** 作品详情：含结果素材列表（签名地址）、来源工具与再次创作上下文（sourceJobId / sourceToolKey） */
  @Get('works/:workId')
  async get(
    @Param('workId', new ParseUUIDPipe()) workId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<WorkDetailDto> {
    return this.workService.get(auth.user.id, workId);
  }

  /** 重命名与收藏（至少修改一项） */
  @Patch('works/:workId')
  async update(
    @Param('workId', new ParseUUIDPipe()) workId: string,
    @ZodBody(workUpdateSchema) input: WorkUpdateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<WorkDetailDto> {
    return this.workService.update(auth.user.id, workId, input, ctx);
  }

  /** 软删除作品（不删除素材与来源任务结果） */
  @Delete('works/:workId')
  async remove(
    @Param('workId', new ParseUUIDPipe()) workId: string,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<WorkDeleteResponse> {
    return this.workService.remove(auth.user.id, workId, ctx);
  }
}
