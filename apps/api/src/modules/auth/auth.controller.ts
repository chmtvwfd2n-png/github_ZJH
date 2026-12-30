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
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  accountDeleteSchema,
  ERROR_CODES,
  loginSchema,
  profileUpdateSchema,
  registerSchema,
  type AccountDeleteInput,
  type AuthMeResponse,
  type LoginInput,
  type ProfileUpdateInput,
  type RegisterInput,
  type SessionListResponse,
} from '@mfaa/contracts';
import { AppError, AuthService, type RequestContext } from '@mfaa/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { clearAuthCookies, ensureCsrfCookie, setAuthCookies } from '../../common/cookies';
import { CurrentAuth, extractSessionToken, Public, RequestCtx, type AuthContextData, type AuthenticatedRequest } from '../../common/http';
import { ZodBody } from '../../common/zod.pipe';
import { APP_CONFIG, type AppConfig } from '../../config';

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async buildMe(token: string): Promise<AuthMeResponse> {
    const { user } = await this.authService.authenticate(token);
    return this.authService.getMe(user);
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @ZodBody(registerSchema) input: RegisterInput,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AuthMeResponse> {
    const result = await this.authService.register(input, ctx);
    setAuthCookies(reply, result.token, this.config);
    return this.buildMe(result.token);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @ZodBody(loginSchema) input: LoginInput,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AuthMeResponse> {
    const result = await this.authService.login(input, ctx);
    setAuthCookies(reply, result.token, this.config);
    return this.buildMe(result.token);
  }

  @Public()
  @Post('demo-login')
  @HttpCode(HttpStatus.OK)
  async demoLogin(
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<AuthMeResponse> {
    const result = await this.authService.demoLogin(ctx);
    setAuthCookies(reply, result.token, this.config);
    return this.buildMe(result.token);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<{ success: true }> {
    await this.authService.logout(extractSessionToken(req), ctx);
    clearAuthCookies(reply);
    return { success: true };
  }

  @Get('me')
  async me(
    @CurrentAuth() auth: AuthContextData,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthMeResponse> {
    ensureCsrfCookie(req, reply, this.config);
    return this.authService.getMe(auth.user);
  }

  @Get('sessions')
  async sessions(@CurrentAuth() auth: AuthContextData): Promise<SessionListResponse> {
    return this.authService.listSessions(auth.user.id, auth.token);
  }

  @Delete('sessions/:id')
  async revokeSession(
    @Param('id', new ParseUUIDPipe()) sessionId: string,
    @CurrentAuth() auth: AuthContextData,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<{ sessionId: string; revokedCurrent: boolean }> {
    const result = await this.authService.revokeSession(auth.user.id, sessionId, auth.token, ctx);
    if (result.revokedCurrent) {
      clearAuthCookies(reply);
    }
    return result;
  }

  /** 微信登录只预留 Provider 接口；未配置 AppID/Secret 时明确提示，不伪造授权流程。 */
  @Public()
  @Get('oauth/wechat/start')
  wechatStart(): never {
    throw new AppError(
      ERROR_CODES.WECHAT_NOT_CONFIGURED,
      501,
      '微信登录尚未配置，请使用邮箱密码登录或演示账号登录',
    );
  }
}

@ApiTags('me')
@Controller('v1/me')
export class MeController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Patch()
  async updateProfile(
    @ZodBody(profileUpdateSchema) input: ProfileUpdateInput,
    @CurrentAuth() auth: AuthContextData,
    @RequestCtx() ctx: RequestContext,
  ): Promise<{ user: AuthMeResponse['user'] }> {
    const user = await this.authService.updateProfile(auth.user.id, input, ctx);
    return { user };
  }

  @Post('export')
  @HttpCode(HttpStatus.OK)
  async exportAccount(
    @CurrentAuth() auth: AuthContextData,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<Record<string, unknown>> {
    const data = await this.authService.exportAccount(auth.user.id, ctx);
    reply.header('Content-Disposition', 'attachment; filename="mfaa-account-export.json"');
    reply.header('Content-Type', 'application/json; charset=utf-8');
    return data;
  }

  @Delete()
  async deleteAccount(
    @ZodBody(accountDeleteSchema) input: AccountDeleteInput,
    @CurrentAuth() auth: AuthContextData,
    @Res({ passthrough: true }) reply: FastifyReply,
    @RequestCtx() ctx: RequestContext,
  ): Promise<{ deleted: true }> {
    const result = await this.authService.deleteAccount(auth.user.id, input, ctx);
    clearAuthCookies(reply);
    return result;
  }
}
