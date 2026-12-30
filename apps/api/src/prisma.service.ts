import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { configureSqliteConnection, PrismaClient } from '@mfaa/db';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
    await configureSqliteConnection(this);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
