import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  jobCreateSchema,
  jobEstimateSchema,
  jobListQuerySchema,
  jobResultSaveSchema,
  jobRetrySchema,
  type JobCreateInput,
  type JobDetailDto,
  type JobDto,
  type JobEstimateInput,
  type JobEstimateResponse,
  type JobEventsResponse,
  type JobListQuery,
  type JobListResponse,
  type JobResultSaveInput,
  type JobResultSaveResponse,
  type JobRetryInput,
} from '@mfaa/contracts';
import { JobService, type RequestContext } from '@mfaa/core';

import { CurrentAuth, RequestCtx, type AuthContextData } from '../../common/http';
import { ZodBody, ZodValidationPipe } from '../../common/zod.pipe';

@ApiTags('jobs')
@Controller('v1')
export class JobController {
  constructor(@Inject(JobService) private readonly jobService: JobService) {}

  /** 预计消耗与当前余额：不创建任务、不扣费 */
  @Post('workspaces/:wid/jobs/estimate')
  @HttpCode(HttpStatus.OK)
  async estimate(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @ZodBody(jobEstimateSchema) input: JobEstimateInput,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<JobEstimateResponse> {
    return this.jobService.estimate(auth.user.id, workspaceId, input);
  }

  /** 创建异步任务：同 clientRequestId 幂等（重复请求返回已有任务，不重复扣费） */
  @Post('workspaces/:wid/jobs')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @ZodBody(jobCreateSchema) input: JobCreateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<JobDto> {
    return this.jobService.submit(auth.user.id, workspaceId, input, ctx);
  }

  @Get('workspaces/:wid/jobs')
  async list(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @Query(new ZodValidationPipe(jobListQuerySchema)) query: JobListQuery,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<JobListResponse> {
    return this.jobService.list(auth.user.id, workspaceId, query);
  }

  /** 任务详情：额外返回 input（仅任务所属工作空间成员可见），用于复制提示词与重新生成 */
  @Get('jobs/:jid')
  async get(
    @Param('jid', new ParseUUIDPipe()) jobId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<JobDetailDto> {
    return this.jobService.get(auth.user.id, jobId);
  }

  @Get('jobs/:jid/events')
  async events(
    @Param('jid', new ParseUUIDPipe()) jobId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<JobEventsResponse> {
    return this.jobService.listEvents(auth.user.id, jobId);
  }

  /** 取消：排队中或处理中可取消，取消与退款在同一事务完成 */
  @Post('jobs/:jid/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('jid', new ParseUUIDPipe()) jobId: string,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<JobDto> {
    return this.jobService.cancel(auth.user.id, jobId, ctx);
  }

  /** 重试：仅失败或已取消的任务可重试；创建新任务（retryOfJobId 指向旧任务）并重新计价扣费 */
  /** 保存结果到素材库和/或作品库（幂等）：targets ∈ ASSET / WORK */
  @Post('jobs/:jid/results/:rid/save')
  @HttpCode(HttpStatus.OK)
  async saveResult(
    @Param('jid', new ParseUUIDPipe()) jobId: string,
    @Param('rid', new ParseUUIDPipe()) resultId: string,
    @ZodBody(jobResultSaveSchema) input: JobResultSaveInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<JobResultSaveResponse> {
    return this.jobService.saveResult(auth.user.id, jobId, resultId, input, ctx);
  }

  @Post('jobs/:jid/retry')
  @HttpCode(HttpStatus.CREATED)
  async retry(
    @Param('jid', new ParseUUIDPipe()) jobId: string,
    @ZodBody(jobRetrySchema) input: JobRetryInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<JobDto> {
    return this.jobService.retry(auth.user.id, jobId, input.clientRequestId, ctx);
  }
}
