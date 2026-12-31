import { reservations_status } from '@prisma/client';
import { ReservationMessageRetentionService } from './reservation-message-retention.service';

const NOW = new Date('2026-12-31T00:00:00.000Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const group = (id: string, overrides: Record<string, unknown> = {}) => ({
  reservation_group_id: id,
  chat_token: 'chat-token',
  status: reservations_status.completed,
  end_time: daysAgo(100),
  actual_end_time: null,
  updated_at: daysAgo(100),
  ...overrides,
});

describe('ReservationMessageRetentionService', () => {
  it('닫히고 90일 지난 대화와 예약이 없는 대화만 지운다', async () => {
    const prisma = {
      reservation_threads: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce(
            ['active', 'gone', 'old', 'recent'].map((reservation_id) => ({
              reservation_id,
            })),
          )
          .mockResolvedValueOnce([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      reservations: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            group('active', { status: reservations_status.confirmed }),
            group('old'),
            group('recent', { end_time: daysAgo(90) }),
          ]),
      },
    };

    await expect(
      new ReservationMessageRetentionService(prisma as never).purgeExpired(NOW),
    ).resolves.toBe(2);

    expect(prisma.reservation_threads.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.reservation_threads.deleteMany).toHaveBeenCalledWith({
      where: { reservation_id: { in: ['gone', 'old'] } },
    });
    expect(prisma.reservation_threads.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          last_message_at: { lt: daysAgo(90) },
          reservation_id: { gt: 'recent' },
        },
      }),
    );
  });
});
