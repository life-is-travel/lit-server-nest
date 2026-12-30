import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import type { SendAdminMessagesDto } from '../dto/admin-message.dto';
import { AdminMessageSenderService } from './admin-message-sender.service';
import { AdminMessageService } from './admin-message.service';

const DAY_KST = new Date('2026-12-30T03:00:00Z'); // 12:00 KST
const NIGHT_KST = new Date('2026-12-30T14:00:00Z'); // 23:00 KST

const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  reservation_group_id: null,
  customer_name: '김하늘',
  customer_phone: '01012345678',
  customer_email: null,
  locale: 'ko',
  status: 'confirmed',
  start_time: new Date('2026-12-30T05:00:00Z'),
  end_time: new Date('2026-12-30T09:00:00Z'),
  stores: {
    business_name: '느린오후',
    store_translations: [{ locale: 'en', text: 'Slow Afternoon' }],
  },
  ...over,
});
const foreign = (over: Record<string, unknown> = {}) =>
  row({
    id: 'r2',
    customer_name: 'Maya',
    customer_phone: 'maya@example.com',
    customer_email: 'maya@example.com',
    locale: 'en',
    ...over,
  });

const dto = (
  over: Partial<SendAdminMessagesDto> = {},
): SendAdminMessagesDto => ({
  requestId: 'req-1',
  kind: 'custom',
  reservationIds: ['r1'],
  texts: { ko: '{name}님 {store} {start}', en: 'Hi {name}, {store}' },
  ...over,
});

describe('AdminMessageService', () => {
  const prisma = {
    reservations: { findMany: jest.fn(), findUnique: jest.fn() },
    admin_messages: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
  };
  const sender = { isConfigured: jest.fn(), send: jest.fn() };
  const service = new AdminMessageService(
    prisma as unknown as PrismaService,
    sender as unknown as AdminMessageSenderService,
  );
  let logs: jest.SpyInstance[];

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: DAY_KST });
    logs = (['log', 'warn', 'error'] as const).map((level) =>
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );
    prisma.admin_messages.findMany.mockResolvedValue([]);
    sender.isConfigured.mockReturnValue(true);
    sender.send.mockResolvedValue({
      accepted: true,
      reason: null,
      providerMessageId: 'G1',
    });
  });
  afterEach(() => jest.useRealTimers());

  const expectNothingSent = () => {
    expect(sender.send).not.toHaveBeenCalled();
    expect(prisma.admin_messages.createMany).not.toHaveBeenCalled();
  };

  it('sends each guest their own language on their own channel', async () => {
    prisma.reservations.findMany.mockResolvedValue([foreign(), row()]);

    const res = await service.send('a1', dto({ reservationIds: ['r1', 'r2'] }));

    expect(sender.send).toHaveBeenCalledWith(
      { channel: 'sms', to: '01012345678' },
      { subject: '[LIT] 예약 안내', text: '김하늘님 느린오후 12월 30일 14:00' },
    );
    expect(sender.send).toHaveBeenCalledWith(
      { channel: 'email', to: 'maya@example.com' },
      {
        subject: '[LIT] About your reservation',
        text: 'Hi Maya, Slow Afternoon',
      },
    );
    expect(res.summary).toMatchObject({ accepted: 2, failed: 0, skipped: 0 });
    expect(res.items.map((i) => i.reservationId)).toEqual(['r1', 'r2']);
  });

  it('stores pending before sending, without any contact', async () => {
    prisma.reservations.findMany.mockResolvedValue([foreign()]);
    sender.send.mockImplementation(() => {
      expect(prisma.admin_messages.createMany).toHaveBeenCalledTimes(1);
      return Promise.resolve({
        accepted: true,
        reason: null,
        providerMessageId: null,
      });
    });

    await service.send('a1', dto({ reservationIds: ['r2'] }));

    const calls = prisma.admin_messages.createMany.mock.calls as Array<
      [{ data: Array<Record<string, unknown>> }]
    >;
    expect(calls[0][0].data).toEqual([
      expect.objectContaining({
        request_id: 'req-1',
        admin_id: 'a1',
        reservation_id: 'r2',
        status: 'pending',
      }),
    ]);
    expect(JSON.stringify(calls)).not.toContain('maya@example.com');
  });

  it('dryRun neither sends nor stores, even at night', async () => {
    jest.setSystemTime(NIGHT_KST);
    prisma.reservations.findMany.mockResolvedValue([row(), foreign()]);

    const res = await service.send(
      'a1',
      dto({ reservationIds: ['r1', 'r2'], dryRun: true }),
    );

    expect(res.summary.ready).toBe(2);
    expect(res.items[0].text).toContain('김하늘님');
    expectNothingSent();
  });

  it('returns the stored result for a repeated requestId', async () => {
    prisma.admin_messages.findMany.mockResolvedValue([
      {
        id: 1n,
        request_id: 'req-1',
        reservation_id: 'r1',
        locale: 'ko',
        channel: 'sms',
        body: '본문',
        status: 'accepted',
        reason: null,
      },
    ]);

    const res = await service.send('a1', dto());

    expect(res.summary.accepted).toBe(1);
    expectNothingSent();
  });

  it('does not send when a concurrent request stored the rows first', async () => {
    prisma.reservations.findMany.mockResolvedValue([row()]);
    prisma.admin_messages.createMany.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    prisma.admin_messages.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          reservation_id: 'r1',
          locale: 'ko',
          channel: 'sms',
          body: '본문',
          status: 'pending',
          reason: null,
        },
      ]);

    const res = await service.send('a1', dto());

    expect(res.summary.pending).toBe(1);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it('sends one message per reservation group', async () => {
    prisma.reservations.findMany.mockResolvedValue([
      row({ id: 'g1', reservation_group_id: 'g1' }),
      row({ id: 'g2', reservation_group_id: 'g1' }),
    ]);

    const res = await service.send('a1', dto({ reservationIds: ['g2', 'g1'] }));

    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].reservationId).toBe('g1');
  });

  describe('kind=cancel', () => {
    it('skips a live reservation and sends to a cancelled one', async () => {
      prisma.reservations.findMany.mockResolvedValue([
        row(),
        foreign({ status: 'rejected' }),
      ]);

      const res = await service.send(
        'a1',
        dto({ kind: 'cancel', reservationIds: ['r1', 'r2'] }),
      );

      expect(res.items[0]).toMatchObject({
        status: 'skipped',
        reason: 'NOT_CANCELLED',
      });
      expect(res.items[1].status).toBe('accepted');
      expect(sender.send).toHaveBeenCalledTimes(1);
    });

    it('skips a group that still has a live member not in the request', async () => {
      prisma.reservations.findMany
        .mockResolvedValueOnce([
          row({ id: 'g1', reservation_group_id: 'g1', status: 'cancelled' }),
        ])
        .mockResolvedValueOnce([
          { id: 'g1', reservation_group_id: 'g1', status: 'cancelled' },
          { id: 'g2', reservation_group_id: 'g1', status: 'confirmed' },
        ]);

      const res = await service.send(
        'a1',
        dto({ kind: 'cancel', reservationIds: ['g1'] }),
      );

      expect(res.items[0].reason).toBe('NOT_CANCELLED');
      expect(sender.send).not.toHaveBeenCalled();
    });
  });

  it('skips foreign numbers without email and {end} without a pick-up time', async () => {
    prisma.reservations.findMany.mockResolvedValue([
      row({ customer_phone: '+81 90-1234-5678' }),
      row({ id: 'r3', end_time: null }),
    ]);

    const res = await service.send(
      'a1',
      dto({ reservationIds: ['r1', 'r3'], texts: { ko: '{end}까지' } }),
    );

    expect(res.items.map((i) => i.reason)).toEqual([
      'NO_CONTACT',
      'NO_END_TIME',
    ]);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it('rejects unknown reservations before sending anything', async () => {
    prisma.reservations.findMany.mockResolvedValue([row()]);
    await expect(
      service.send('a1', dto({ reservationIds: ['r1', 'nope'] })),
    ).rejects.toMatchObject({
      status: 404,
      response: {
        code: 'RESERVATION_NOT_FOUND',
        details: { reservationIds: ['nope'] },
      },
    });
    expectNothingSent();
  });

  it('rejects when a recipient language has no text', async () => {
    prisma.reservations.findMany.mockResolvedValue([row(), foreign()]);
    await expect(
      service.send(
        'a1',
        dto({ reservationIds: ['r1', 'r2'], texts: { ko: 'x', en: '  ' } }),
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'TEXT_MISSING', details: { locales: ['en'] } },
    });
    expectNothingSent();
  });

  it('rejects when a needed channel is not configured', async () => {
    prisma.reservations.findMany.mockResolvedValue([row()]);
    sender.isConfigured.mockReturnValue(false);
    await expect(service.send('a1', dto())).rejects.toMatchObject({
      status: 503,
      response: { code: 'MESSAGE_CONFIG_MISSING' },
    });
    expectNothingSent();
  });

  it('at night allows one guest but not several', async () => {
    jest.setSystemTime(NIGHT_KST);
    prisma.reservations.findMany.mockResolvedValue([row(), foreign()]);
    await expect(
      service.send('a1', dto({ reservationIds: ['r1', 'r2'] })),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'QUIET_HOURS' },
    });
    expectNothingSent();

    prisma.reservations.findMany.mockResolvedValue([row()]);
    await expect(service.send('a1', dto())).resolves.toMatchObject({
      summary: { accepted: 1 },
    });
  });

  it('keeps going after a failure and logs no contact or body', async () => {
    prisma.reservations.findMany.mockResolvedValue([row(), foreign()]);
    sender.send.mockResolvedValueOnce({
      accepted: false,
      reason: 'SEND_FAILED:1025',
      providerMessageId: null,
    });
    prisma.admin_messages.update.mockRejectedValueOnce(new Error('db'));

    const res = await service.send('a1', dto({ reservationIds: ['r1', 'r2'] }));

    expect(res.summary).toMatchObject({ accepted: 1, failed: 1 });
    expect(res.items[0]).toMatchObject({
      status: 'failed',
      reason: 'SEND_FAILED:1025',
    });
    const logged = JSON.stringify(logs.map((spy) => spy.mock.calls as unknown));
    expect(logged).toContain('admin_message.sent');
    expect(logged).toContain('admin_message.result_save_failed');
    for (const secret of [
      '01012345678',
      'maya@example.com',
      '김하늘',
      'Maya',
    ]) {
      expect(logged).not.toContain(secret);
    }
  });

  it('lists history for the whole group of a reservation', async () => {
    prisma.reservations.findUnique.mockResolvedValue({
      reservation_group_id: 'g1',
    });
    prisma.admin_messages.count.mockResolvedValue(1);
    prisma.admin_messages.findMany.mockResolvedValue([
      { id: 7n, reservation_id: 'g1', body: null, status: 'accepted' },
    ]);

    const res = await service.list({ reservationId: 'g2', page: 2, limit: 10 });

    expect(prisma.admin_messages.findMany).toHaveBeenCalledWith({
      where: { reservation_id: 'g1' },
      orderBy: { id: 'desc' },
      skip: 10,
      take: 10,
    });
    expect(res.items[0].id).toBe('7');
    expect(() => JSON.stringify(res)).not.toThrow();
  });
});
