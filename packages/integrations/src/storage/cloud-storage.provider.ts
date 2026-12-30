import { ERROR_CODES } from '@mfaa/contracts';
import { AppError, type SignedUrlInput, type StorageProvider } from '@mfaa/core';

/**
 * S3 / 阿里云 OSS 适配器骨架。
 * 阶段二不接入任何云 SDK，也不编造上传/签名接口；缺少配置或尚未实现时安全降级并给出清晰提示。
 * 真实接入需要：Bucket/Endpoint/Region、最小权限 AccessKey、签名 URL 有效期策略、CORS、私有读与生命周期规则。
 */
abstract class CloudStorageSkeleton implements StorageProvider {
  abstract readonly name: string;
  abstract readonly requiredKeys: readonly string[];

  constructor(private readonly env: Record<string, string | undefined>) {}

  missingConfig(): string[] {
    return this.requiredKeys.filter((key) => !this.env[key]);
  }

  isConfigured(): boolean {
    // 即使配置齐备，阶段二也尚未实现真实 SDK 调用，因此始终视为“未就绪”
    return false;
  }

  private notAvailable(): AppError {
    const missing = this.missingConfig();
    const detail = missing.length > 0 ? `缺少配置：${missing.join('、')}` : '适配器尚未实现真实 SDK 接入';
    return new AppError(
      ERROR_CODES.STORAGE_NOT_CONFIGURED,
      503,
      `${this.name} 对象存储适配器当前仅骨架（${detail}）。本地/演示请使用 STORAGE_DRIVER=local。`,
    );
  }

  async putFile(): Promise<void> {
    throw this.notAvailable();
  }

  async putBuffer(): Promise<void> {
    throw this.notAvailable();
  }

  async delete(): Promise<void> {
    throw this.notAvailable();
  }

  async getBuffer(): Promise<Buffer> {
    throw this.notAvailable();
  }

  async createSignedUrl(_input: SignedUrlInput): Promise<string> {
    throw this.notAvailable();
  }
}

export class S3StorageProvider extends CloudStorageSkeleton {
  readonly name = 'S3';
  readonly requiredKeys = ['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const;

  constructor(env: Record<string, string | undefined>) {
    super(env);
  }
}

export class OssStorageProvider extends CloudStorageSkeleton {
  readonly name = '阿里云 OSS';
  readonly requiredKeys = ['OSS_BUCKET', 'OSS_REGION', 'OSS_ACCESS_KEY_ID', 'OSS_ACCESS_KEY_SECRET'] as const;

  constructor(env: Record<string, string | undefined>) {
    super(env);
  }
}
