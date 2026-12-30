import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { SESSION_COOKIE } from './common/http';
import type { AppConfig } from './config';

/**
 * OpenAPI 骨架：按控制器自动扫描路由；请求/响应字段的权威定义在 @mfaa/contracts 的 Zod Schema 中。
 * 生产环境不暴露 Swagger UI。
 */
export function configureOpenApi(app: NestFastifyApplication, config: AppConfig): void {
  if (config.nodeEnv === 'production') {
    return;
  }
  const documentConfig = new DocumentBuilder()
    .setTitle('AI 创作工坊 API')
    .setDescription(
      '阶段三：认证、工作空间、素材库与任务/额度内核。所有工作空间资源均校验成员归属；非成员统一返回 404。响应错误格式为 { error: { code, message, details?, requestId } }。',
    )
    .setVersion('0.3.0')
    .addCookieAuth(SESSION_COOKIE)
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, documentConfig);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/openapi.json',
  });
}
