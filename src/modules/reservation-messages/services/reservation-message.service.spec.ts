/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { Logger } from '@nestjs/common';
import { reservations_status } from '@prisma/client';
import { ReservationMessageService } from './reservation-message.service';

const TOKEN = 'chat-token';
const OPEN = { isOpen: true, nextOpenAt: null, closesToday: '21:00' };
const CLOSED = {
  isOpen: false,
  nextOpenAt: new Date('2027-01-01T01:00:00.000Z'),
  closesToday: '21:00',
};

const reservation = (overrides: Record<string, unknown> = {}) => ({
  id: 'res_1',
  store_id: 'store_1',
  reservation_group_id: 'res_1',
  chat_token: TOKEN,
  customer_name: 'Yuka',
  customer_email: 'yuka@example.com',
  locale: 'ja',
  status: reservations_status.confirmed,
  start_time: new Date('2026-12-31T02:00:00.000Z'),
  end_time: new Date('2026-12-31T08:00:00.000Z'),
  actual_end_time: null,
  updated_at: new Date('2026-12-30T00:00:00.000Z'),
  ...overrides,
});

const message = (id: number, overrides: Record<string, unknown> = {}) => ({
  id: BigInt(id),
  reservation_id: 'res_1',
  sender: 'store',
  sender_staff_id: null,
  quick_code: null,
  body: '네, 괜찮아요',
  translated_body: 'はい、大丈夫です',
  translate_status: 'ok',
  created_at: new Date('2026-12-31T03:00:00.000Z'),
  ...overrides,
});

const createService = ({
  rows = [reservation()],
  openState = OPEN,
}: { rows?: ReturnType<typeof reservation>[]; openState?: object } = {}) => {
  const prisma = {
    reservations: {
      findMany: jest.fn().mockResolvedValue(rows),
      findFirst: jest.fn().mockResolvedValue(rows[0] ?? null),
    },
    reservation_threads: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn(),
      updateMany: jest.fn(),
    },
    reservation_messages: {
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
        message(1, data),
      ),
    },
    $transaction: jest.fn((queries: unknown[]) => Promise.all(queries)),
  };
  const storeInfo = {
    load: jest.fn().mockResolvedValue(
      new Map([
        [
          'store_1',
          {
            name: '빈마마파파',
            nameTranslations: { ja: 'ビンママパパ' },
            openState,
          },
        ],
      ]),
    ),
  };
  const notifier = { pushCustomerMessage: jest.fn() };
  const translator = {
    enabled: true,
    translate: jest.fn().mockResolvedValue('번역문'),
  };
  return {
    service: new ReservationMessageService(
      prisma as never,
      storeInfo as never,
      notifier as never,
      translator,
    ),
    prisma,
    storeInfo,
    notifier,
    translator,
  };
};

const owner = { storeId: 'store_1', role: 'owner' } as never;
const savedMessage = (prisma: ReturnType<typeof createService>['prisma']) =>
  prisma.reservation_messages.create.mock.calls[0][0].data;

describe('ReservationMessageService', () => {
  describe('접근', () => {
    it('토큰이 틀리거나 비었거나 다른 예약의 토큰이면 404다', async () => {
      const empty = createService({ rows: [] });
      await expect(
        empty.service.listForGuest('res_1', 'wrong'),
      ).rejects.toMatchObject({ response: { code: 'RESERVATION_NOT_FOUND' } });

      const { service, prisma } = createService();
      await expect(
        service.listForGuest('res_other', TOKEN),
      ).rejects.toMatchObject({ status: 404 });
      prisma.reservations.findMany.mockClear();
      await expect(service.listForGuest('res_1', '')).rejects.toMatchObject({
        status: 404,
      });
      expect(prisma.reservations.findMany).not.toHaveBeenCalled();
    });

    it('chat_token으로만 찾는다', async () => {
      const { service, prisma } = createService();
      await service.listForGuest('res_1', TOKEN);
      expect(prisma.reservations.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { chat_token: TOKEN } }),
      );
    });

    it('그룹의 어느 예약으로 와도 같은 대화방이다', async () => {
      const { service, prisma } = createService({
        rows: [reservation({ id: 'res_2' }), reservation()],
      });
      await service.listForGuest('res_2', TOKEN);
      expect(prisma.reservation_messages.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { reservation_id: 'res_1' } }),
      );
    });

    it('다른 매장의 예약은 404다', async () => {
      const { service, prisma } = createService({ rows: [] });
      await expect(
        service.listForStore('store_2', 'res_1'),
      ).rejects.toMatchObject({ status: 404 });
      expect(prisma.reservations.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'res_1', store_id: 'store_2' },
        }),
      );
    });
  });

  describe('조회', () => {
    it('손님에게는 손님 언어로 주고 연락처를 넣지 않는다', async () => {
      const { service, prisma } = createService({ openState: CLOSED });
      prisma.reservation_messages.findMany.mockResolvedValue([message(5)]);

      const result = await service.listForGuest('res_1', TOKEN);

      expect(result.store).toEqual({ name: 'ビンママパパ' });
      expect(result.thread).toEqual({
        open: true,
        closesAt: null,
        storeOpenNow: false,
        nextOpenAt: CLOSED.nextOpenAt,
      });
      expect(result.messages[0]).toEqual({
        id: 5,
        sender: 'store',
        kind: 'text',
        text: 'はい、大丈夫です',
        original: '네, 괜찮아요',
        translateFailed: false,
        createdAt: expect.any(Date),
      });
      expect(result.quickReplies?.[0]).toEqual({
        code: 'late',
        text: '少し遅れそうです',
      });
      expect(result.customer).toBeUndefined();
      expect(JSON.stringify(result)).not.toMatch(/yuka@|chat-token/);
    });

    it('매장에게는 한국어로 주고 보낸 글의 번역문도 보여준다', async () => {
      const { service, prisma } = createService();
      prisma.reservation_messages.findMany.mockResolvedValue([
        message(6),
        message(5, {
          sender: 'customer',
          body: '遅れます',
          translated_body: '늦어요',
        }),
      ]);

      const result = await service.listForStore('store_1', 'res_1');

      expect(result.messages).toEqual([
        expect.objectContaining({
          id: 5,
          text: '늦어요',
          original: '遅れます',
          translated: null,
        }),
        expect.objectContaining({
          id: 6,
          text: '네, 괜찮아요',
          original: null,
          translated: 'はい、大丈夫です',
        }),
      ]);
      expect(result.customer).toEqual({ name: 'Yuka', locale: 'ja' });
      expect(result.quickReplies?.map(({ code }) => code)).toEqual([
        'ok',
        'take_your_time',
        'sorry',
        'closing_at',
        'thanks',
      ]);
      expect(prisma.reservation_threads.updateMany).not.toHaveBeenCalled();
    });

    it('오늘 마감 시각이 없으면 영업시간 안내를 빼고 준다', async () => {
      const { service } = createService({
        openState: { ...OPEN, closesToday: null },
      });
      const result = await service.listForStore('store_1', 'res_1');
      expect(result.quickReplies?.map(({ code }) => code)).not.toContain(
        'closing_at',
      );
    });

    it('새 메시지가 없는 폴링은 매장 정보도 읽지 않고 쓰지도 않는다', async () => {
      const { service, prisma, storeInfo } = createService();
      const result = await service.listForGuest('res_1', TOKEN, 7);
      expect(result).toEqual({
        thread: { open: true, closesAt: null },
        messages: [],
      });
      expect(prisma.reservation_messages.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { reservation_id: 'res_1', id: { gt: 7 } },
          orderBy: { id: 'asc' },
        }),
      );
      expect(storeInfo.load).not.toHaveBeenCalled();
      expect(prisma.reservation_threads.updateMany).not.toHaveBeenCalled();
    });

    it('손님이 본 마지막 매장 메시지를 기록한다', async () => {
      const { service, prisma } = createService();
      prisma.reservation_messages.findMany.mockResolvedValue([
        message(8),
        message(9, { sender: 'customer' }),
      ]);
      await service.listForGuest('res_1', TOKEN, 7);
      expect(prisma.reservation_threads.updateMany).toHaveBeenCalledWith({
        where: {
          reservation_id: 'res_1',
          customer_notified_message_id: { lt: 8 },
        },
        data: { customer_notified_message_id: 8 },
      });
    });
  });

  describe('보내기', () => {
    it('손님 글은 한국어로 번역해 저장하고 영업 중이면 바로 알린다', async () => {
      const { service, prisma, notifier, translator } = createService();

      const result = await service.sendFromGuest('res_1', TOKEN, {
        text: ' 遅れます ',
      });

      expect(translator.translate).toHaveBeenCalledWith('遅れます', 'ko');
      expect(savedMessage(prisma)).toMatchObject({
        reservation_id: 'res_1',
        sender: 'customer',
        body: '遅れます',
        translated_body: '번역문',
        translate_status: 'ok',
      });
      expect(result.text).toBe('遅れます');
      expect(notifier.pushCustomerMessage).toHaveBeenCalledWith({
        storeId: 'store_1',
        storeName: '빈마마파파',
        reservationId: 'res_1',
        customerName: 'Yuka',
        text: '번역문',
      });
    });

    it('영업시간 밖이면 푸시를 미룬다', async () => {
      const { service, prisma, notifier } = createService({
        openState: CLOSED,
      });
      await service.sendFromGuest('res_1', TOKEN, { text: '遅れます' });
      expect(notifier.pushCustomerMessage).not.toHaveBeenCalled();
      expect(prisma.reservation_threads.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ store_push_pending: true }),
        }),
      );
    });

    it('매장 답장은 보류된 푸시를 지우고 메일을 3분 뒤로 한 번만 잡는다', async () => {
      const { service, prisma, translator } = createService();
      const before = Date.now();

      await service.sendFromStore(owner, 'res_1', { text: '네' });

      expect(translator.translate).toHaveBeenCalledWith('네', 'ja');
      const [thread, mail] =
        prisma.reservation_threads.updateMany.mock.calls.map(
          (call: { where: object; data: Record<string, unknown> }[]) => call[0],
        );
      expect(thread.data).toMatchObject({
        last_sender: 'store',
        store_push_pending: false,
      });
      expect(mail.where).toEqual({
        reservation_id: 'res_1',
        customer_mail_due_at: null,
      });
      const dueAt = (mail.data.customer_mail_due_at as Date).getTime();
      expect(dueAt - before).toBeGreaterThanOrEqual(180_000);
      expect(dueAt - before).toBeLessThan(185_000);
    });

    it('이메일이 없는 예약에는 메일을 잡지 않는다', async () => {
      const { service, prisma } = createService({
        rows: [reservation({ customer_email: null })],
      });
      await service.sendFromStore(owner, 'res_1', { text: '네' });
      expect(prisma.reservation_threads.updateMany).toHaveBeenCalledTimes(1);
    });

    it('직원이 보내면 직원 id를 남긴다', async () => {
      const { service, prisma } = createService();
      await service.sendFromStore(
        { storeId: 'store_1', role: 'staff', staffId: 'staff_1' } as never,
        'res_1',
        { text: '네' },
      );
      expect(savedMessage(prisma).sender_staff_id).toBe('staff_1');
    });

    it('빠른 답장은 번역 API를 부르지 않는다', async () => {
      const { service, prisma, translator } = createService();
      await service.sendFromStore(owner, 'res_1', { quickCode: 'closing_at' });
      expect(translator.translate).not.toHaveBeenCalled();
      expect(savedMessage(prisma)).toMatchObject({
        quick_code: 'closing_at',
        body: '오늘은 21:00까지 영업해요. 그 전에 와 주시면 감사하겠습니다',
        translated_body: expect.stringContaining('21:00まで'),
        translate_status: 'skipped',
      });
    });

    it('손님 빠른 문장은 손님 언어로 저장하고 매장에는 한국어로 간다', async () => {
      const { service, prisma } = createService();
      await service.sendFromGuest('res_1', TOKEN, { quickCode: 'late' });
      expect(savedMessage(prisma)).toMatchObject({
        body: '少し遅れそうです',
        translated_body: '조금 늦을 것 같아요',
      });
    });

    it('한국어 손님은 번역하지 않는다', async () => {
      const { service, prisma, translator } = createService({
        rows: [reservation({ locale: 'ko' })],
      });
      await service.sendFromGuest('res_1', TOKEN, { text: '늦어요' });
      expect(translator.translate).not.toHaveBeenCalled();
      expect(savedMessage(prisma)).toMatchObject({
        translated_body: null,
        translate_status: 'skipped',
      });
    });

    it('번역이 원문과 같으면 원문만 보여준다', async () => {
      const { service, prisma, translator } = createService();
      translator.translate.mockResolvedValue('OK');
      await service.sendFromGuest('res_1', TOKEN, { text: 'OK' });
      expect(savedMessage(prisma)).toMatchObject({
        translated_body: null,
        translate_status: 'ok',
      });
    });

    it('번역이 실패하거나 키가 없으면 원문을 전달한다', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const failed = createService();
      failed.translator.translate.mockRejectedValue(new Error('timeout'));
      await expect(
        failed.service.sendFromGuest('res_1', TOKEN, { text: '遅れます' }),
      ).resolves.toMatchObject({ translateFailed: true });
      expect(JSON.stringify(warn.mock.calls)).not.toContain('遅れます');

      const disabled = createService();
      disabled.translator.enabled = false;
      await disabled.service.sendFromGuest('res_1', TOKEN, { text: 'はい' });
      expect(disabled.translator.translate).not.toHaveBeenCalled();
      expect(savedMessage(disabled.prisma).translate_status).toBe('failed');
    });

    it.each([
      ['둘 다 없음', {}, 'VALIDATION_ERROR'],
      ['공백뿐', { text: '  ' }, 'VALIDATION_ERROR'],
      ['둘 다 있음', { text: '네', quickCode: 'ok' }, 'VALIDATION_ERROR'],
      ['1,001자', { text: 'a'.repeat(1001) }, 'MESSAGE_TOO_LONG'],
      ['없는 코드', { quickCode: 'nope' }, 'QUICK_REPLY_UNAVAILABLE'],
      ['손님 전용 코드', { quickCode: 'late' }, 'QUICK_REPLY_UNAVAILABLE'],
      ['객체 기본 속성', { quickCode: 'toString' }, 'QUICK_REPLY_UNAVAILABLE'],
    ])('%s이면 400이고 저장하지 않는다', async (_name, dto, code) => {
      const { service, prisma } = createService();
      await expect(
        service.sendFromStore(owner, 'res_1', dto),
      ).rejects.toMatchObject({ status: 400, response: { code } });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('닫힌 대화에는 보낼 수 없지만 읽을 수는 있다', async () => {
      const { service, translator } = createService({
        rows: [reservation({ status: reservations_status.cancelled })],
      });
      await expect(
        service.sendFromGuest('res_1', TOKEN, { text: '遅れます' }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'THREAD_CLOSED' },
      });
      expect(translator.translate).not.toHaveBeenCalled();
      await expect(service.listForGuest('res_1', TOKEN)).resolves.toMatchObject(
        { thread: { open: false }, quickReplies: [] },
      );
    });
  });

  describe('답을 기다리는 대화', () => {
    it('열린 대화만 마지막 메시지(한국어)와 함께 준다', async () => {
      const { service, prisma } = createService({
        rows: [
          reservation(),
          reservation({
            id: 'res_9',
            reservation_group_id: 'res_9',
            status: reservations_status.cancelled,
          }),
        ],
      });
      prisma.reservation_threads.findMany.mockResolvedValue([
        { reservation_id: 'res_9' },
        { reservation_id: 'res_1' },
      ]);
      const last = (id: number, reservation_id: string) =>
        message(id, {
          reservation_id,
          sender: 'customer',
          translated_body: '늦어요',
        });
      prisma.reservation_messages.findMany.mockResolvedValue([
        last(3, 'res_1'),
        last(4, 'res_9'),
      ]);

      await expect(service.listAwaitingReply('store_1')).resolves.toEqual([
        {
          reservationId: 'res_1',
          customerName: 'Yuka',
          customerLocale: 'ja',
          startTime: expect.any(Date),
          lastMessage: '늦어요',
          lastMessageAt: expect.any(Date),
        },
      ]);
    });

    it('없으면 더 조회하지 않는다', async () => {
      const { service, prisma } = createService();
      await expect(service.listAwaitingReply('store_1')).resolves.toEqual([]);
      expect(prisma.reservations.findMany).not.toHaveBeenCalled();
    });
  });
});
