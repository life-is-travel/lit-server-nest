import { Prisma } from '@prisma/client';
import { LuggagePhotoRetentionService } from './luggage-photo-retention.service';

const BASE = 'https://cdn.example.com';
const NOW = new Date('2026-12-10T00:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const createService = () => {
  const prisma = {
    reservations: {
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    },
    notifications: { updateMany: jest.fn() },
  };
  const r2 = {
    delete: jest.fn().mockResolvedValue(undefined),
    keyFromPublicUrl: jest.fn((url: string) =>
      url.startsWith(`${BASE}/`) ? url.slice(BASE.length + 1) : null,
    ),
  };
  const service = new LuggagePhotoRetentionService(
    prisma as never,
    r2 as never,
  );
  return { service, prisma, r2 };
};

describe('LuggagePhotoRetentionService', () => {
  it('체크아웃(없으면 예정 종료) 후 30일이 지난 끝난 예약만 찾는다', async () => {
    const { service, prisma } = createService();

    await service.purgeExpired(NOW);

    const [[args]] = prisma.reservations.findMany.mock.calls as [
      [{ where: Record<string, unknown> }],
    ];
    const where = args.where;
    const cutoff = new Date(NOW.getTime() - 30 * DAY);
    expect(where.status).toEqual({
      in: ['completed', 'cancelled', 'no_show', 'rejected'],
    });
    expect(where.OR).toEqual([
      { actual_end_time: { lte: cutoff } },
      { actual_end_time: null, end_time: { lte: cutoff } },
    ]);
    expect(where.AND).toEqual([
      { luggage_image_urls: { not: Prisma.DbNull } },
      { luggage_image_urls: { not: Prisma.JsonNull } },
    ]);
  });

  it('R2 사진을 지우고 예약·알림의 사진 URL을 비운다', async () => {
    const { service, prisma, r2 } = createService();
    prisma.reservations.findMany.mockResolvedValueOnce([
      {
        id: 'res_1',
        luggage_image_urls: [
          `${BASE}/reservations/store_1/luggage/a.jpg`,
          `${BASE}/guest-luggage/tok/b.jpg`,
        ],
      },
    ]);

    const result = await service.purgeExpired(NOW);

    expect((r2.delete.mock.calls as [string][]).map(([key]) => key)).toEqual([
      'reservations/store_1/luggage/a.jpg',
      'guest-luggage/tok/b.jpg',
    ]);
    expect(prisma.reservations.update).toHaveBeenCalledWith({
      where: { id: 'res_1' },
      data: { luggage_image_urls: Prisma.DbNull },
    });
    expect(prisma.notifications.updateMany).toHaveBeenCalledWith({
      where: { related_id: 'res_1' },
      data: { luggage_image_urls: Prisma.DbNull },
    });
    expect(result).toEqual({ reservations: 1, objects: 2, failed: 0 });
  });

  it('R2 삭제가 실패하면 URL을 남겨 다음에 다시 시도하고, 이번 실행에서는 건너뛴다', async () => {
    const { service, prisma, r2 } = createService();
    prisma.reservations.findMany.mockResolvedValueOnce([
      { id: 'res_fail', luggage_image_urls: [`${BASE}/x.jpg`] },
      { id: 'res_ok', luggage_image_urls: [`${BASE}/y.jpg`] },
    ]);
    r2.delete.mockRejectedValueOnce(new Error('R2 down'));

    const result = await service.purgeExpired(NOW);

    expect(prisma.reservations.update).toHaveBeenCalledTimes(1);
    expect(prisma.reservations.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'res_ok' } }),
    );
    expect(result).toEqual({ reservations: 1, objects: 1, failed: 1 });
  });

  it('우리 버킷이 아닌 URL은 R2에 묻지 않고 DB에서만 비운다', async () => {
    const { service, prisma, r2 } = createService();
    prisma.reservations.findMany.mockResolvedValueOnce([
      { id: 'res_1', luggage_image_urls: ['https://other.example.com/z.jpg'] },
    ]);

    const result = await service.purgeExpired(NOW);

    expect(r2.delete).not.toHaveBeenCalled();
    expect(prisma.reservations.update).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ reservations: 1, objects: 0, failed: 0 });
  });

  it('한 번에 100건씩 끝날 때까지 이어서 처리한다', async () => {
    const { service, prisma } = createService();
    const page = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `${prefix}${i}`,
        luggage_image_urls: [`${BASE}/${prefix}${i}.jpg`],
      }));
    prisma.reservations.findMany
      .mockResolvedValueOnce(page('a', 100))
      .mockResolvedValueOnce(page('b', 3));

    const result = await service.purgeExpired(NOW);

    expect(prisma.reservations.findMany).toHaveBeenCalledTimes(2);
    expect(result.reservations).toBe(103);
  });
});
