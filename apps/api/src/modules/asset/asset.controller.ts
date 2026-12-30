import { rm } from 'node:fs/promises';

import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  assetBatchDeleteSchema,
  assetBatchUpdateSchema,
  assetListQuerySchema,
  assetUpdateSchema,
  type AssetBatchDeleteInput,
  type AssetBatchDeleteResponse,
  type AssetBatchUpdateInput,
  type AssetBatchUpdateResponse,
  type AssetDto,
  type AssetListQuery,
  type AssetListResponse,
  type AssetUpdateInput,
} from '@mfaa/contracts';
import { AssetService, type RequestContext, type UploadAssetInput } from '@mfaa/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { CurrentAuth, RequestCtx, type AuthContextData } from '../../common/http';
import { ZodBody, ZodValidationPipe } from '../../common/zod.pipe';
import { APP_CONFIG, type AppConfig } from '../../config';
import { parseAssetUpload } from './upload-parser';

@ApiTags('assets')
@Controller('v1')
export class AssetController {
  constructor(
    @Inject(AssetService) private readonly assetService: AssetService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** 上传单个素材（multipart/form-data，文件字段名 file；可选 category、tags 字段） */
  @Post('workspaces/:wid/assets')
  @HttpCode(HttpStatus.CREATED)
  async upload(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @Req() req: FastifyRequest,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AssetDto> {
    const input: UploadAssetInput = await parseAssetUpload(req, this.config);
    try {
      return await this.assetService.upload(auth.user.id, workspaceId, input, ctx);
    } finally {
      await rm(input.tempPath, { force: true });
    }
  }

  @Get('workspaces/:wid/assets')
  async list(
    @Param('wid', new ParseUUIDPipe()) workspaceId: string,
    @Query(new ZodValidationPipe(assetListQuerySchema)) query: AssetListQuery,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<AssetListResponse> {
    return this.assetService.list(auth.user.id, workspaceId, query);
  }

  @Post('assets/batch-delete')
  @HttpCode(HttpStatus.OK)
  async batchDelete(
    @ZodBody(assetBatchDeleteSchema) input: AssetBatchDeleteInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AssetBatchDeleteResponse> {
    return this.assetService.batchDeleteAcrossWorkspaces(auth.user.id, input.ids, ctx);
  }

  @Post('assets/batch-update')
  @HttpCode(HttpStatus.OK)
  async batchUpsert(
    @ZodBody(assetBatchUpdateSchema) input: AssetBatchUpdateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AssetBatchUpdateResponse> {
    return this.assetService.batchUpdateAcrossWorkspaces(auth.user.id, input, ctx);
  }

  @Get('assets/:id')
  async get(
    @Param('id', new ParseUUIDPipe()) assetId: string,
    @CurrentAuth() auth: AuthContextData,
  ): Promise<AssetDto> {
    return this.assetService.get(auth.user.id, assetId);
  }

  @Patch('assets/:id')
  async update(
    @Param('id', new ParseUUIDPipe()) assetId: string,
    @ZodBody(assetUpdateSchema) input: AssetUpdateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AssetDto> {
    return this.assetService.update(auth.user.id, assetId, input, ctx);
  }

  @Delete('assets/:id')
  async remove(
    @Param('id', new ParseUUIDPipe()) assetId: string,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<{ deleted: true; id: string }> {
    return this.assetService.delete(auth.user.id, assetId, ctx);
  }

  /** 预览/播放：302 跳转到短时签名地址（本地为 /api/v1/files/{token}） */
  @Get('assets/:id/content')
  async content(
    @Param('id', new ParseUUIDPipe()) assetId: string,
    @CurrentAuth() auth: AuthContextData,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const url = await this.assetService.createRedirectUrl(auth.user.id, assetId, 'inline');
    reply.header('Cache-Control', 'no-store');
    reply.redirect(url, 302);
  }

  /** 下载：302 跳转到带 Content-Disposition: attachment 的短时签名地址 */
  @Get('assets/:id/download')
  async download(
    @Param('id', new ParseUUIDPipe()) assetId: string,
    @CurrentAuth() auth: AuthContextData,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const url = await this.assetService.createRedirectUrl(auth.user.id, assetId, 'attachment');
    reply.header('Cache-Control', 'no-store');
    reply.redirect(url, 302);
  }
}
