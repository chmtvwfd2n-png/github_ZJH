export type StorageDisposition = 'inline' | 'attachment';

export interface SignedUrlInput {
  key: string;
  mimeType: string;
  ttlSeconds: number;
  disposition: StorageDisposition;
  /** 下载时的原始文件名（仅用于 Content-Disposition） */
  filename?: string;
}

/** 本地适配器解析签名 token 后返回的文件信息；对象存储适配器不实现 resolveSignedToken。 */
export interface LocalSignedFile {
  absolutePath: string;
  mimeType: string;
  disposition: StorageDisposition;
  filename: string;
}

/**
 * 对象存储端口：业务层只依赖此接口。
 * 本地适配器：文件落盘到私有目录，返回 /api/v1/files/{token} 短时签名地址，由 API 校验签名并支持 Range。
 * 对象存储适配器（S3/OSS 骨架）：返回供应商预签名 URL，由 API 302 跳转。
 */
export interface StorageProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** 缺失的配置项名称（仅名称，不含值），用于错误提示与 /ready 检查 */
  missingConfig(): string[];
  putFile(key: string, sourcePath: string, mimeType: string): Promise<void>;
  putBuffer(key: string, data: Buffer, mimeType: string): Promise<void>;
  /** 读取对象内容（结果保存复制、图生图参考图读取等；本地适配器可用，云端骨架未实现） */
  getBuffer(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  createSignedUrl(input: SignedUrlInput): Promise<string>;
  /** 仅本地适配器实现；镜像部署下应由共享存储（S3/OSS）替代 */
  resolveSignedToken?(token: string): Promise<LocalSignedFile | null>;
}
