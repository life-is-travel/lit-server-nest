import { Logger } from '@nestjs/common';
import { ReservationMessageNotifier } from './reservation-message-notifier.service';

const NOW = new Date('2026-12-31T03:00:00.000Z');
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000);

const createNotifier = (isOpen = true) => {
  const prisma = {
    reservation_threads: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    reservations: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'res_1',
          customer_email: 'yuka@example.com',
          locale: 'ja',
          chat_token: 'chat-token',
        },
      ]),
    },
    reservation_messages: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const storeInfo = {
    load: jest
      .fn()
      .mockResolvedValue(
        new Map([
          [
            'store_1',
            { name: '빈마마파파', nameTranslations: {}, openState: { isOpen } },
          ],
        ]),
      ),
  };
  const push = { notifyStore: jest.fn().mockResolvedValue(undefined) };
  const mail = {
    sendReservationReplyEmail: jest.fn().mockResolvedValue(undefined),
  };
  return {
    notifier: new ReservationMessageNotifier(
      prisma as never,
      storeInfo as never,
      push as never,
      mail as never,
    ),
    prisma,
    push,
    mail,
  };
};

describe('ReservationMessageNotifier', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  describe('매장 푸시', () => {
    it('본문은 60자까지, 이모지를 자르지 않고 보낸다', () => {
      const { notifier, push } = createNotifier();
      notifier.pushCustomerMessage({
        storeId: 'store_1',
        storeName: '빈마마파파',
        reservationId: 'res_1',
        customerName: 'Yuka',
        text: '😊'.repeat(70),
      });
      expect(push.notifyStore).toHaveBeenCalledWith('store_1', {
        title: '[빈마마파파] 손님 메시지가 왔어요',
        body: `Yuka · ${'😊'.repeat(60)}`,
        data: {
          type: 'reservation_message',
          reservationId: 'res_1',
          storeId: 'store_1',
        },
      });
    });

    it('보류된 메시지는 문을 열면 매장에 한 번만 알린다', async () => {
      const { notifier, prisma, push } = createNotifier();
      prisma.reservation_threads.findMany.mockResolvedValue([
        { reservation_id: 'res_1', store_id: 'store_1' },
        { reservation_id: 'res_2', store_id: 'store_1' },
      ]);
      prisma.reservation_threads.updateMany.mockResolvedValue({ count: 2 });

      await notifier.sendPendingPushes(NOW);

      expect(push.notifyStore).toHaveBeenCalledTimes(1);
      expect(push.notifyStore).toHaveBeenCalledWith(
        'store_1',
        expect.objectContaining({
          body: '영업시간이 아닐 때 손님 2명이 메시지를 보냈어요.',
        }),
      );
    });

    it('아직 닫혀 있거나 다른 서버가 먼저 보냈으면 보내지 않는다', async () => {
      const pending = [{ reservation_id: 'res_1', store_id: 'store_1' }];
      const closed = createNotifier(false);
      closed.prisma.reservation_threads.findMany.mockResolvedValue(pending);
      await closed.notifier.sendPendingPushes(NOW);
      expect(
        closed.prisma.reservation_threads.updateMany,
      ).not.toHaveBeenCalled();
      expect(closed.push.notifyStore).not.toHaveBeenCalled();

      const claimed = createNotifier();
      claimed.prisma.reservation_threads.findMany.mockResolvedValue(pending);
      claimed.prisma.reservation_threads.updateMany.mockResolvedValue({
        count: 0,
      });
      await claimed.notifier.sendPendingPushes(NOW);
      expect(claimed.push.notifyStore).not.toHaveBeenCalled();
    });
  });

  describe('손님 답장 메일', () => {
    const thread = (overrides: Record<string, unknown> = {}) => ({
      reservation_id: 'res_1',
      store_id: 'store_1',
      last_message_at: minutesAgo(3),
      customer_notified_message_id: BigInt(4),
      customer_mail_due_at: NOW,
      ...overrides,
    });
    const setup = (overrides: Record<string, unknown> = {}) => {
      const context = createNotifier();
      context.prisma.reservation_threads.findMany.mockResolvedValue([
        thread(overrides),
      ]);
      context.prisma.reservation_messages.findMany.mockResolvedValue([
        { id: BigInt(5), body: '네', translated_body: 'はい' },
        { id: BigInt(6), body: 'OK', translated_body: null },
      ]);
      return context;
    };

    it('못 본 답장을 모아 한 통으로 보내고 보낸 곳까지 기록한다', async () => {
      const { notifier, prisma, mail } = setup();
      await notifier.sendDueReplyMails(NOW);
      expect(prisma.reservation_messages.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            reservation_id: 'res_1',
            sender: 'store',
            id: { gt: BigInt(4) },
          },
        }),
      );
      expect(mail.sendReservationReplyEmail).toHaveBeenCalledTimes(1);
      expect(mail.sendReservationReplyEmail).toHaveBeenCalledWith(
        'yuka@example.com',
        expect.objectContaining({
          chatToken: 'chat-token',
          messages: ['はい', 'OK'],
        }),
      );
      expect(prisma.reservation_threads.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: { customer_notified_message_id: BigInt(6) },
        }),
      );
    });

    it('손님이 이미 봤거나 다른 서버가 맡았으면 보내지 않는다', async () => {
      const seen = setup();
      seen.prisma.reservation_messages.findMany.mockResolvedValue([]);
      await seen.notifier.sendDueReplyMails(NOW);
      expect(seen.mail.sendReservationReplyEmail).not.toHaveBeenCalled();

      const claimed = setup();
      claimed.prisma.reservation_threads.updateMany.mockResolvedValue({
        count: 0,
      });
      await claimed.notifier.sendDueReplyMails(NOW);
      expect(claimed.mail.sendReservationReplyEmail).not.toHaveBeenCalled();
    });

    it('실패하면 10분 뒤 다시 보내고 1시간이 지나면 그만둔다', async () => {
      const recent = setup();
      recent.mail.sendReservationReplyEmail.mockRejectedValue(
        new Error('smtp'),
      );
      await recent.notifier.sendDueReplyMails(NOW);
      expect(
        recent.prisma.reservation_threads.updateMany,
      ).toHaveBeenLastCalledWith({
        where: { reservation_id: 'res_1', customer_mail_due_at: null },
        data: { customer_mail_due_at: minutesAgo(-10) },
      });

      const old = setup({ last_message_at: minutesAgo(61) });
      old.mail.sendReservationReplyEmail.mockRejectedValue(new Error('smtp'));
      await old.notifier.sendDueReplyMails(NOW);
      expect(old.prisma.reservation_threads.updateMany).toHaveBeenCalledTimes(
        1,
      );
    });
  });
});
