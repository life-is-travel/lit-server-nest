import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { reservation_threads } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { MailService } from '../../auth/services/mail.service';
import { StorePushService } from '../../push/store-push.service';
import {
  MessageStoreInfo,
  MessageStoreInfoService,
} from './message-store-info.service';

const BATCH_SIZE = 50;
const PUSH_PREVIEW_LENGTH = 60;
const MAIL_RETRY_DELAY_MS = 10 * 60 * 1000;
/** 마지막 메시지에서 이 시간이 지나면 메일 재시도를 그만둔다. */
const MAIL_RETRY_WINDOW_MS = 60 * 60 * 1000;

export type CustomerMessagePush = {
  storeId: string;
  storeName: string;
  reservationId: string;
  customerName: string;
  text: string;
};

type MailReservation = {
  id: string;
  customer_email: string | null;
  locale: string;
  chat_token: string | null;
};

/**
 * 예약 메시지 알림(F-031): 손님 메시지 → 매장 푸시, 매장 답장 → 손님 메일.
 * cron은 보내기 전에 조건부 UPDATE로 대화방을 차지하므로 서버가 여러 대여도 한 번만 보낸다.
 */
@Injectable()
export class ReservationMessageNotifier {
  private readonly logger = new Logger(ReservationMessageNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeInfo: MessageStoreInfoService,
    private readonly storePushService: StorePushService,
    private readonly mailService: MailService,
  ) {}

  /** 푸시 실패가 메시지 전송 결과를 바꾸지 않도록 기다리지 않는다. */
  pushCustomerMessage(push: CustomerMessagePush): void {
    const preview = [...push.text].slice(0, PUSH_PREVIEW_LENGTH).join('');
    this.push(
      push.storeId,
      push.reservationId,
      `[${push.storeName}] 손님 메시지가 왔어요`,
      `${push.customerName} · ${preview}`,
    ).catch((err: unknown) => this.logger.error('예약 메시지 푸시 실패', err));
  }

  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'reservation-message-push' })
  async handlePendingPushes(): Promise<void> {
    try {
      await this.sendPendingPushes();
    } catch (err: unknown) {
      this.logger.error('보류된 메시지 푸시 cron 실패', err);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: 'reservation-message-mail' })
  async handleDueReplyMails(): Promise<void> {
    try {
      await this.sendDueReplyMails();
    } catch (err: unknown) {
      this.logger.error('답장 메일 cron 실패', err);
    }
  }

  /** 영업시간 밖에 온 메시지를 문 연 매장마다 한 번에 알린다. */
  async sendPendingPushes(now: Date = new Date()): Promise<void> {
    const threads = await this.prisma.reservation_threads.findMany({
      where: { store_push_pending: true },
      orderBy: { last_message_at: 'desc' },
      select: { reservation_id: true, store_id: true },
    });
    if (threads.length === 0) {
      return;
    }

    const stores = await this.storeInfo.load(
      threads.map((thread) => thread.store_id),
      now,
    );
    for (const [storeId, store] of stores) {
      if (!store.openState.isOpen) {
        continue;
      }
      const ids = threads
        .filter((thread) => thread.store_id === storeId)
        .map((thread) => thread.reservation_id);
      const { count } = await this.prisma.reservation_threads.updateMany({
        where: { reservation_id: { in: ids }, store_push_pending: true },
        data: { store_push_pending: false },
      });
      if (count === 0) {
        continue;
      }
      await this.push(
        storeId,
        ids[0],
        `[${store.name}] 손님 메시지가 왔어요`,
        `영업시간이 아닐 때 손님 ${count}명이 메시지를 보냈어요.`,
      ).catch((err: unknown) =>
        this.logger.error('보류된 메시지 푸시 실패', err),
      );
    }
  }

  /** 3분 동안 모인 매장 답장 중 손님이 아직 못 본 것만 메일 한 통으로 보낸다. */
  async sendDueReplyMails(now: Date = new Date()): Promise<void> {
    const threads = await this.prisma.reservation_threads.findMany({
      where: { customer_mail_due_at: { lte: now } },
      orderBy: { customer_mail_due_at: 'asc' },
      take: BATCH_SIZE,
    });
    if (threads.length === 0) {
      return;
    }

    const [reservations, stores] = await Promise.all([
      this.prisma.reservations.findMany({
        where: { id: { in: threads.map((thread) => thread.reservation_id) } },
        select: {
          id: true,
          customer_email: true,
          locale: true,
          chat_token: true,
        },
      }),
      this.storeInfo.load(
        threads.map((thread) => thread.store_id),
        now,
      ),
    ]);
    const reservationById = new Map(reservations.map((row) => [row.id, row]));

    for (const thread of threads) {
      const { count } = await this.prisma.reservation_threads.updateMany({
        where: {
          reservation_id: thread.reservation_id,
          customer_mail_due_at: thread.customer_mail_due_at,
        },
        data: { customer_mail_due_at: null },
      });
      if (count === 0) {
        continue;
      }
      try {
        await this.sendReplyMail(
          thread,
          reservationById.get(thread.reservation_id),
          stores.get(thread.store_id),
        );
      } catch (err: unknown) {
        this.logger.error(
          `답장 메일 실패 reservation=${thread.reservation_id}`,
          err,
        );
        await this.retryReplyMail(thread, now);
      }
    }
  }

  private async sendReplyMail(
    thread: reservation_threads,
    reservation: MailReservation | undefined,
    store: MessageStoreInfo | undefined,
  ): Promise<void> {
    if (!reservation?.customer_email || !reservation.chat_token || !store) {
      return;
    }
    const unseen = await this.prisma.reservation_messages.findMany({
      where: {
        reservation_id: thread.reservation_id,
        sender: 'store',
        id: { gt: thread.customer_notified_message_id },
      },
      orderBy: { id: 'asc' },
      select: { id: true, body: true, translated_body: true },
    });
    const last = unseen.at(-1);
    if (!last) {
      return;
    }

    await this.mailService.sendReservationReplyEmail(
      reservation.customer_email,
      {
        reservationId: reservation.id,
        chatToken: reservation.chat_token,
        locale: reservation.locale,
        storeName: store.name,
        storeNameTranslations: store.nameTranslations,
        messages: unseen.map((row) => row.translated_body ?? row.body),
      },
    );
    await this.prisma.reservation_threads.updateMany({
      where: {
        reservation_id: thread.reservation_id,
        customer_notified_message_id: { lt: last.id },
      },
      data: { customer_notified_message_id: last.id },
    });
  }

  private async retryReplyMail(
    thread: reservation_threads,
    now: Date,
  ): Promise<void> {
    if (
      now.getTime() - thread.last_message_at.getTime() >
      MAIL_RETRY_WINDOW_MS
    ) {
      return;
    }
    await this.prisma.reservation_threads.updateMany({
      where: {
        reservation_id: thread.reservation_id,
        customer_mail_due_at: null,
      },
      data: {
        customer_mail_due_at: new Date(now.getTime() + MAIL_RETRY_DELAY_MS),
      },
    });
  }

  private push(
    storeId: string,
    reservationId: string,
    title: string,
    body: string,
  ): Promise<void> {
    return this.storePushService.notifyStore(storeId, {
      title,
      body,
      data: { type: 'reservation_message', reservationId, storeId },
    });
  }
}
