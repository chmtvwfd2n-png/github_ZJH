import {
  ACCOUNT_DELETE_CONFIRM_TEXT,
  DEMO_ACCOUNT,
  ERROR_CODES,
  LEGAL_VERSIONS,
} from '@mfaa/contracts';
import type { AccountDeleteInput, AuthMeResponse, RegisterInput, LoginInput, ProfileUpdateInput, SessionListResponse, UserDto } from '@mfaa/contracts';
import type { PrismaClient, Session, User } from '@mfaa/db';

import { writeAudit } from './audit';
import type { CoreConfig, RequestContext } from './config';
import { AppError, errors } from './errors';
import { toUserDto, toWorkspaceSummary } from './mappers';
import { provisionWorkspace } from './provisioning';
import { findUserMemberships } from './queries';
import type { StorageProvider } from './storage.port';
import {
  generateOpaqueToken,
  hashDocument,
  hashPassword,
  sha256Hex,
  toAuditContext,
  verifyPassword,
} from './security';

interface SessionTokenResult {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface AuthResult {
  token: string;
  expiresAt: Date;
}

const TERMS_STATEMENT = '我已阅读并同意《用户协议》（占位草案，正式版本以上线时法务审核文本为准）';
const PRIVACY_STATEMENT = '我已阅读并同意《隐私政策》（占位草案，正式版本以上线时法务审核文本为准）';

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: CoreConfig,
    private readonly storage?: StorageProvider,
  ) {}

  private get sessionTtlMs(): number {
    return this.config.sessionTtlDays * 24 * 60 * 60 * 1000;
  }

  private nextSessionToken(): SessionTokenResult {
    const token = generateOpaqueToken(32);
    return {
      token,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + this.sessionTtlMs),
    };
  }

  private async createSession(
    tx: Pick<PrismaClient, 'session'>,
    userId: string,
    ctx: RequestContext,
  ): Promise<SessionTokenResult> {
    const next = this.nextSessionToken();
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await tx.session.create({
      data: {
        userId,
        tokenHash: next.tokenHash,
        expiresAt: next.expiresAt,
        ipHash: audit.ipHash,
        userAgent: audit.userAgent,
      },
    });
    return next;
  }

  /** 根据 Cookie / Bearer Token 校验会话，失败统一抛出 UNAUTHENTICATED。 */
  async authenticate(token: string | undefined | null): Promise<{ user: User; session: Session }> {
    if (!token) {
      throw errors.unauthenticated();
    }
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: true },
    });
    const now = new Date();
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime() ||
      session.user.deletedAt !== null ||
      session.user.status !== 'ACTIVE'
    ) {
      throw errors.unauthenticated('登录状态已失效，请重新登录');
    }
    return { user: session.user, session };
  }

  async register(input: RegisterInput, ctx: RequestContext): Promise<AuthResult> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw errors.conflict(ERROR_CODES.EMAIL_TAKEN, '该邮箱已注册，请直接登录');
    }

    const passwordHash = await hashPassword(input.password);
    const audit = toAuditContext(ctx, this.config.privacyPepper);

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          nickname: input.nickname,
          avatarKey: 'indigo',
          role: 'USER',
          status: 'ACTIVE',
          lastLoginAt: new Date(),
        },
      });

      const { workspaceId } = await provisionWorkspace(tx, {
        ownerId: user.id,
        name: `${input.nickname}的工作空间`,
        source: 'register',
        audit,
      });

      await tx.consentRecord.create({
        data: {
          workspaceId,
          userId: user.id,
          type: 'TERMS',
          documentVersion: LEGAL_VERSIONS.terms,
          documentHash: hashDocument('TERMS', LEGAL_VERSIONS.terms, TERMS_STATEMENT),
          statement: TERMS_STATEMENT,
        },
      });
      await tx.consentRecord.create({
        data: {
          workspaceId,
          userId: user.id,
          type: 'PRIVACY',
          documentVersion: LEGAL_VERSIONS.privacy,
          documentHash: hashDocument('PRIVACY', LEGAL_VERSIONS.privacy, PRIVACY_STATEMENT),
          statement: PRIVACY_STATEMENT,
        },
      });

      const session = await this.createSession(tx, user.id, ctx);

      await writeAudit(tx, {
        workspaceId,
        actorUserId: user.id,
        action: 'user.register',
        resourceType: 'user',
        resourceId: user.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { workspaceId },
      });

      return session;
    });

    return { token: result.token, expiresAt: result.expiresAt };
  }

  async login(input: LoginInput, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const invalid = () =>
      new AppError(ERROR_CODES.INVALID_CREDENTIALS, 401, '邮箱或密码不正确');

    if (!user || user.deletedAt !== null || user.status !== 'ACTIVE' || !user.passwordHash) {
      throw invalid();
    }

    const passwordOk = await verifyPassword(input.password, user.passwordHash);
    if (!passwordOk) {
      throw invalid();
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const result = await this.prisma.$transaction(async (tx) => {
      const session = await this.createSession(tx, user.id, ctx);
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      await writeAudit(tx, {
        actorUserId: user.id,
        action: 'auth.login',
        resourceType: 'session',
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { method: 'password' },
      });
      return session;
    });

    return { token: result.token, expiresAt: result.expiresAt };
  }

  /** 演示账号登录：仅在 DEMO_MODE=true 时可用，不伪装成微信或真实第三方登录。 */
  async demoLogin(ctx: RequestContext): Promise<AuthResult> {
    if (!this.config.demoMode) {
      throw new AppError(ERROR_CODES.DEMO_DISABLED, 403, '演示登录未开启，请使用邮箱密码登录');
    }

    const user = await this.prisma.user.findUnique({ where: { email: DEMO_ACCOUNT.email } });
    if (!user || user.deletedAt !== null || user.status !== 'ACTIVE') {
      throw new AppError(
        ERROR_CODES.DEMO_ACCOUNT_NOT_SEEDED,
        503,
        '演示账号尚未初始化，请先运行数据库 seed 后再试',
      );
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const result = await this.prisma.$transaction(async (tx) => {
      const session = await this.createSession(tx, user.id, ctx);
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      await writeAudit(tx, {
        actorUserId: user.id,
        action: 'auth.login',
        resourceType: 'session',
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { method: 'demo' },
      });
      return session;
    });

    return { token: result.token, expiresAt: result.expiresAt };
  }

  async logout(token: string | undefined | null, ctx: RequestContext): Promise<void> {
    if (!token) {
      return;
    }
    const tokenHash = sha256Hex(token);
    const session = await this.prisma.session.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt) {
      return;
    }
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    await writeAudit(this.prisma, {
      actorUserId: session.userId,
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: session.id,
      requestId: audit.requestId,
      ipHash: audit.ipHash,
    });
  }

  async getMe(user: User): Promise<AuthMeResponse> {
    const memberships = await findUserMemberships(this.prisma, user.id);
    const workspaces = memberships.map(toWorkspaceSummary);
    return {
      user: toUserDto(user),
      workspaces,
      currentWorkspaceId: workspaces[0]?.id ?? null,
      meta: {
        engineMode: this.config.engineMode,
        demoMode: this.config.demoMode,
        queueDriver: this.config.queueDriver,
        storageDriver: this.config.storageDriver,
      },
    };
  }

  async listSessions(userId: string, currentToken: string | undefined | null): Promise<SessionListResponse> {
    const currentHash = currentToken ? sha256Hex(currentToken) : null;
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return {
      items: sessions.map((session) => ({
        id: session.id,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        userAgent: session.userAgent,
        isCurrent: currentHash !== null && session.tokenHash === currentHash,
      })),
    };
  }

  async revokeSession(
    userId: string,
    sessionId: string,
    currentToken: string | undefined | null,
    ctx: RequestContext,
  ): Promise<{ sessionId: string; revokedCurrent: boolean }> {
    const session = await this.prisma.session.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw errors.notFound('会话不存在或已失效');
    }
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const currentHash = currentToken ? sha256Hex(currentToken) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      await writeAudit(tx, {
        actorUserId: userId,
        action: 'auth.session_revoke',
        resourceType: 'session',
        resourceId: session.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { self: true },
      });
    });
    return { sessionId: session.id, revokedCurrent: currentHash !== null && session.tokenHash === currentHash };
  }

  async updateProfile(userId: string, input: ProfileUpdateInput, ctx: RequestContext): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status !== 'ACTIVE') {
      throw errors.unauthenticated();
    }
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
          ...(input.avatarKey !== undefined ? { avatarKey: input.avatarKey } : {}),
        },
      });
      await writeAudit(tx, {
        actorUserId: userId,
        action: 'user.profile_update',
        resourceType: 'user',
        resourceId: userId,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: {
          changed: Object.keys(input).filter((key) => input[key as keyof ProfileUpdateInput] !== undefined),
        },
      });
      return next;
    });
    return toUserDto(updated);
  }

  async exportAccount(userId: string, ctx: RequestContext): Promise<Record<string, unknown>> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status !== 'ACTIVE') {
      throw errors.unauthenticated();
    }

    const memberships = await findUserMemberships(this.prisma, userId);
    const workspaceIds = memberships.map((membership) => membership.workspaceId);
    const audit = toAuditContext(ctx, this.config.privacyPepper);

    const [assets, works, jobs, ledger, consents, sessions] = await Promise.all([
      this.prisma.asset.findMany({
        where: { workspaceId: { in: workspaceIds }, uploaderId: userId },
        select: {
          id: true, workspaceId: true, kind: true, originalName: true, mimeType: true, sizeBytes: true,
          width: true, height: true, durationMs: true, category: true, source: true, createdAt: true, deletedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.work.findMany({
        where: { workspaceId: { in: workspaceIds }, createdById: userId },
        select: { id: true, workspaceId: true, title: true, kind: true, visibility: true, isFavorite: true, createdAt: true, deletedAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.generationJob.findMany({
        where: { workspaceId: { in: workspaceIds }, userId },
        select: {
          id: true, workspaceId: true, toolKey: true, providerKey: true, providerMode: true, status: true,
          inputJson: true, costCredits: true, isDemo: true, createdAt: true, finishedAt: true, errorCode: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.creditLedger.findMany({
        where: { workspaceId: { in: workspaceIds } },
        select: { id: true, workspaceId: true, type: true, amount: true, balanceAfter: true, jobId: true, note: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.consentRecord.findMany({
        where: { userId },
        select: { id: true, workspaceId: true, jobId: true, type: true, documentVersion: true, documentHash: true, statement: true, createdAt: true, revokedAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.session.findMany({
        where: { userId },
        select: { id: true, createdAt: true, expiresAt: true, revokedAt: true, userAgent: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    await writeAudit(this.prisma, {
      actorUserId: userId,
      action: 'account.export',
      resourceType: 'user',
      resourceId: userId,
      requestId: audit.requestId,
      ipHash: audit.ipHash,
    });

    return {
      exportedAt: new Date().toISOString(),
      formatVersion: 1,
      user: {
        id: user.id,
        email: user.email,
        nickname: user.nickname,
        avatarKey: user.avatarKey,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
      },
      workspaces: memberships.map((membership) => ({
        id: membership.workspace.id,
        name: membership.workspace.name,
        role: membership.role,
        plan: membership.workspace.subscription?.plan.code ?? null,
        status: membership.workspace.status,
        createdAt: membership.workspace.createdAt.toISOString(),
      })),
      memberships: memberships.map((membership) => ({
        workspaceId: membership.workspaceId,
        role: membership.role,
        joinedAt: membership.createdAt.toISOString(),
      })),
      assets,
      works,
      jobs: jobs.map((job) => ({
        ...job,
        input: safeParseJson(job.inputJson),
        inputJson: undefined,
        createdAt: job.createdAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null,
      })),
      creditLedger: ledger.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })),
      consentRecords: consents.map((record) => ({
        ...record,
        createdAt: record.createdAt.toISOString(),
        revokedAt: record.revokedAt?.toISOString() ?? null,
      })),
      sessions: sessions.map((session) => ({
        ...session,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        revokedAt: session.revokedAt?.toISOString() ?? null,
      })),
      note: '本导出不包含密码哈希、会话令牌、存储密钥或原始媒体文件；媒体文件可在素材库/作品库中逐个下载。',
    };
  }

  async deleteAccount(
    userId: string,
    input: AccountDeleteInput,
    ctx: RequestContext,
  ): Promise<{ deleted: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status !== 'ACTIVE') {
      throw errors.unauthenticated();
    }
    if (input.confirm !== ACCOUNT_DELETE_CONFIRM_TEXT) {
      throw errors.validation(`请输入“${ACCOUNT_DELETE_CONFIRM_TEXT}”以确认`);
    }
    if (!user.passwordHash) {
      throw new AppError(ERROR_CODES.INVALID_PASSWORD, 400, '该账号未设置密码，无法通过密码确认注销');
    }
    const passwordOk = await verifyPassword(input.password, user.passwordHash);
    if (!passwordOk) {
      throw new AppError(ERROR_CODES.INVALID_PASSWORD, 400, '当前密码不正确');
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const now = new Date();

    // 记录需要清理物理文件的素材（阶段二素材库接入后生效）
    const assetFiles = await this.prisma.asset.findMany({
      where: { uploaderId: userId, deletedAt: null },
      select: { storageKey: true, thumbnailKey: true },
    });

    await this.prisma.$transaction(async (tx) => {
      // 吊销全部会话，使所有设备立即退出
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      // 软删除用户上传的素材与创建的作品
      await tx.asset.updateMany({ where: { uploaderId: userId, deletedAt: null }, data: { deletedAt: now } });
      await tx.work.updateMany({ where: { createdById: userId, deletedAt: null }, data: { deletedAt: now } });
      // 归档该用户拥有的工作空间（账本与审计仍保留以满足合规留存）
      await tx.workspace.updateMany({
        where: { ownerId: userId, status: 'ACTIVE' },
        data: { status: 'ARCHIVED', deletedAt: now },
      });
      // PII 假名化
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted+${userId}@deleted.invalid`,
          nickname: '已注销用户',
          avatarKey: null,
          passwordHash: null,
          status: 'DELETED',
          deletedAt: now,
        },
      });
      await writeAudit(tx, {
        actorUserId: userId,
        action: 'account.delete',
        resourceType: 'user',
        resourceId: userId,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { sessionsRevoked: true },
      });
    });

    if (this.storage?.isConfigured()) {
      const keys = assetFiles.flatMap((file) => [
        file.storageKey,
        ...(file.thumbnailKey ? [file.thumbnailKey] : []),
      ]);
      await Promise.allSettled(keys.map((key) => this.storage?.delete(key) ?? Promise.resolve()));
    }

    return { deleted: true };
  }
}

function safeParseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
