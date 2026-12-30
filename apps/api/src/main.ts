import 'reflect-metadata';

import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { AppModule } from './app.module';
import { loadConfig } from './config';
import { configureOpenApi } from './openapi';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  // 签名文件 URL 的 token 可能较长，放宽路由参数长度上限
  const adapter = new FastifyAdapter({ trustProxy: true, routerOptions: { maxParamLength: 4096 } });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: config.nodeEnv === 'test' ? false : ['log', 'error', 'warn'],
  });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 1,
      fields: 10,
      fieldSize: 64 * 1024,
    },
  });
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: config.webOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization'],
  });
  app.enableShutdownHooks();

  configureOpenApi(app, config);

  await app.listen(config.port, '0.0.0.0');
  // 启动日志不包含密钥；只说明模式与地址
  console.log(
    `[api] listening on http://localhost:${config.port} (engine=${config.engineMode}, queue=${config.queueDriver}, storage=${config.storageDriver}, demoMode=${config.demoMode})`,
  );
}

void bootstrap();
