import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, loadConfig } from './config';

/** 全局配置模块：保证 AuthModule / WorkspaceModule / 守卫 / 拦截器都能注入 APP_CONFIG。 */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig() }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
