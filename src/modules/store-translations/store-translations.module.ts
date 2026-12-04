import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/database/prisma.module';
import { ClaudeStoreTranslator } from './claude-store-translator';
import {
  STORE_TRANSLATOR,
  StoreTranslationService,
} from './store-translation.service';

@Module({
  imports: [PrismaModule],
  providers: [
    StoreTranslationService,
    { provide: STORE_TRANSLATOR, useClass: ClaudeStoreTranslator },
  ],
})
export class StoreTranslationsModule {}
