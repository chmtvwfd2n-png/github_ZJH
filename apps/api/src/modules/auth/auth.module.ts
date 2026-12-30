import { Module } from '@nestjs/common';
import { AuthService, type StorageProvider } from '@mfaa/core';

import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { STORAGE_PROVIDER } from '../../storage.module';
import { AuthController, MeController } from './auth.controller';

@Module({
  controllers: [AuthController, MeController],
  providers: [
    {
      provide: AuthService,
      useFactory: (prisma: PrismaService, config: AppConfig, storage: StorageProvider) =>
        new AuthService(prisma, config, storage),
      inject: [PrismaService, APP_CONFIG, STORAGE_PROVIDER],
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}
