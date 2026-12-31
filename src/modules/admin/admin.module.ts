import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/database/prisma.module';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { AdminMessagesController } from './admin-messages.controller';
import { AdminReservationsController } from './admin-reservations.controller';
import { AdminStoresController } from './admin-stores.controller';
import { AdminMessageRetentionService } from './services/admin-message-retention.service';
import { AdminMessageSenderService } from './services/admin-message-sender.service';
import { AdminMessageService } from './services/admin-message.service';
import { AdminReservationCancelService } from './services/admin-reservation-cancel.service';
import { AdminStoreMetricsService } from './services/admin-store-metrics.service';
import { AdminStoreReservationsService } from './services/admin-store-reservations.service';
import { AdminStoreService } from './services/admin-store.service';
import { AdminStoreTimeseriesService } from './services/admin-store-timeseries.service';

/**
 * F-018 관리자 매장 운영 현황, F-029 예약 안내 메시지, F-030 예약 취소. AdminAuthGuard는 AdminAuthModule에서,
 * AuthThrottlerGuard·MailService는 AuthModule에서 가져온다.
 */
@Module({
  imports: [
    PrismaModule,
    AuthModule,
    AdminAuthModule,
    NotificationsModule,
    ReservationsModule,
  ],
  controllers: [
    AdminStoresController,
    AdminMessagesController,
    AdminReservationsController,
  ],
  providers: [
    AdminStoreService,
    AdminStoreMetricsService,
    AdminStoreTimeseriesService,
    AdminStoreReservationsService,
    AdminMessageService,
    AdminMessageSenderService,
    AdminMessageRetentionService,
    AdminReservationCancelService,
  ],
})
export class AdminModule {}
