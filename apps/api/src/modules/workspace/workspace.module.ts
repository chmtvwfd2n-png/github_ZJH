import { Module } from '@nestjs/common';
import { WorkspaceService } from '@mfaa/core';

import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { PlansController, WorkspaceController } from './workspace.controller';

@Module({
  controllers: [WorkspaceController, PlansController],
  providers: [
    {
      provide: WorkspaceService,
      useFactory: (prisma: PrismaService, config: AppConfig) => new WorkspaceService(prisma, config),
      inject: [PrismaService, APP_CONFIG],
    },
  ],
  exports: [WorkspaceService],
})
export class WorkspaceModule {}
