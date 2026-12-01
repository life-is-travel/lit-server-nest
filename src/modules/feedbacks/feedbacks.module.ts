import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../../common/database/prisma.module';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AuthModule } from '../auth/auth.module';
import { AdminFeedbacksController } from './admin-feedbacks.controller';
import { CustomerFeedbacksController } from './customer-feedbacks.controller';
import { FeedbacksController } from './feedbacks.controller';
import { FeedbackThrottlerGuard } from './guards/feedback-throttler.guard';
import { FeedbacksService } from './services/feedbacks.service';

/**
 * 요청 횟수 제한 설정은 AuthModule(전역 ThrottlerModule) 한 곳에만 둔다.
 * 피드백 작성 한도(30초 1회)는 FeedbacksController의 @Throttle이 정한다.
 */
@Module({
  imports: [ConfigModule, PrismaModule, AuthModule, AdminAuthModule],
  controllers: [
    FeedbacksController,
    CustomerFeedbacksController,
    AdminFeedbacksController,
  ],
  providers: [FeedbacksService, FeedbackThrottlerGuard],
})
export class FeedbacksModule {}
