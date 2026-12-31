import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PushModule } from '../push/push.module';
import { GuestReservationMessagesController } from './guest-reservation-messages.controller';
import { MessageStoreInfoService } from './services/message-store-info.service';
import { ReservationMessageNotifier } from './services/reservation-message-notifier.service';
import { ReservationMessageRetentionService } from './services/reservation-message-retention.service';
import { ReservationMessageService } from './services/reservation-message.service';
import { StoreReservationMessagesController } from './store-reservation-messages.controller';
import { ClaudeMessageTranslator } from './translation/claude-message-translator';
import { TRANSLATION_PROVIDER } from './translation/translation-provider';

@Module({
  imports: [AuthModule, PushModule],
  controllers: [
    GuestReservationMessagesController,
    StoreReservationMessagesController,
  ],
  providers: [
    MessageStoreInfoService,
    ReservationMessageService,
    ReservationMessageNotifier,
    ReservationMessageRetentionService,
    { provide: TRANSLATION_PROVIDER, useClass: ClaudeMessageTranslator },
  ],
})
export class ReservationMessagesModule {}
