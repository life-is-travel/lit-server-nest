import { reservations_status } from '@prisma/client';
import { ReservationQueryService } from './reservation-query.service';

const createReservationQueryService = () => {
  const prisma = {
    reservations: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    reservation_threads: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  return {
    service: new ReservationQueryService(prisma as never),
    prisma,
  };
};

describe('ReservationQueryService', () => {
  it('limits customer reservation lists to the authenticated customer id', async () => {
    const { service, prisma } = createReservationQueryService();

    prisma.reservations.count.mockResolvedValue(0);
    prisma.reservations.findMany.mockResolvedValue([]);

    const result = await service.listCustomerReservations('cust_1', {
      status: reservations_status.confirmed,
      storeId: 'store_1',
      page: 1,
      limit: 20,
    });

    expect(prisma.reservations.count).toHaveBeenCalledWith({
      where: {
        customer_id: 'cust_1',
        store_id: 'store_1',
        status: reservations_status.confirmed,
      },
    });
    expect(prisma.reservations.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          customer_id: 'cust_1',
          store_id: 'store_1',
          status: reservations_status.confirmed,
        },
      }),
    );
    expect(result).toEqual({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
    });
  });

  describe('매장 목록의 needsReply', () => {
    const row = (id: string, overrides: Record<string, unknown> = {}) => ({
      id,
      reservation_group_id: id,
      store_id: 'store_1',
      status: reservations_status.confirmed,
      chat_token: 'secret-chat-token',
      start_time: new Date('2026-12-31T02:00:00Z'),
      end_time: new Date('2026-12-31T06:00:00Z'),
      ...overrides,
    });
    const list = async (rows: object[], awaiting: string[]) => {
      const { service, prisma } = createReservationQueryService();
      prisma.reservations.count.mockResolvedValue(rows.length);
      prisma.reservations.findMany.mockResolvedValue(rows);
      prisma.reservation_threads.findMany.mockResolvedValue(
        awaiting.map((reservation_id) => ({ reservation_id })),
      );
      const result = await service.listStoreReservations('store_1', {
        page: 1,
        limit: 20,
      });
      return { result, prisma };
    };

    it('손님이 마지막으로 보낸 열린 대화만 true이고 토큰은 나가지 않는다', async () => {
      const { result, prisma } = await list(
        [
          row('res_1'),
          row('res_2', { reservation_group_id: 'res_1' }),
          row('res_3'),
          row('res_4', { status: reservations_status.cancelled }),
        ],
        ['res_1'],
      );
      expect(result.items.map(({ needsReply }) => needsReply)).toEqual([
        true,
        true,
        false,
        false,
      ]);
      expect(prisma.reservation_threads.findMany).toHaveBeenCalledWith({
        where: {
          reservation_id: { in: ['res_1', 'res_3'] },
          last_sender: 'customer',
        },
        select: { reservation_id: true },
      });
      expect(JSON.stringify(result)).not.toContain('secret-chat-token');
    });

    it('대화할 수 있는 예약이 없으면 조회하지 않는다', async () => {
      const { result, prisma } = await list(
        [row('res_1', { chat_token: null })],
        [],
      );
      expect(result.items[0].needsReply).toBe(false);
      expect(prisma.reservation_threads.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getStoreReservationByCode', () => {
    const row = (id: string, status: reservations_status) =>
      ({
        id,
        store_id: 'store_1',
        status,
        customer_name: '김손님',
        phone_number: '01000000000',
        start_time: new Date('2026-12-01T02:00:00Z'),
        end_time: new Date('2026-12-01T06:00:00Z'),
        duration: 4,
        bag_count: 1,
        total_amount: 4500,
        luggage_image_urls: null,
      }) as never;

    it('finds the store reservation whose id ends with the code (case-insensitive)', async () => {
      const { service, prisma } = createReservationQueryService();
      prisma.reservations.findMany.mockResolvedValue([
        row('res_aaaa-bbbb-cccc-abc123', reservations_status.confirmed),
      ]);

      const result = await service.getStoreReservationByCode(
        'store_1',
        ' ABC123 ',
      );

      expect(prisma.reservations.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { store_id: 'store_1', id: { endsWith: 'abc123' } },
        }),
      );
      expect(result.id).toBe('res_aaaa-bbbb-cccc-abc123');
    });

    it('prefers the active reservation when an old one shares the code', async () => {
      const { service, prisma } = createReservationQueryService();
      prisma.reservations.findMany.mockResolvedValue([
        row('res_old-abc123', reservations_status.completed),
        row('res_new-abc123', reservations_status.confirmed),
      ]);

      const result = await service.getStoreReservationByCode(
        'store_1',
        'abc123',
      );

      expect(result.id).toBe('res_new-abc123');
    });

    it('rejects with 409 when two active reservations share the code', async () => {
      const { service, prisma } = createReservationQueryService();
      prisma.reservations.findMany.mockResolvedValue([
        row('res_a-abc123', reservations_status.confirmed),
        row('res_b-abc123', reservations_status.in_progress),
      ]);

      await expect(
        service.getStoreReservationByCode('store_1', 'abc123'),
      ).rejects.toMatchObject({
        response: { code: 'RESERVATION_CODE_AMBIGUOUS' },
      });
    });

    it('returns 404 when nothing matches and 400 for a malformed code', async () => {
      const { service, prisma } = createReservationQueryService();
      prisma.reservations.findMany.mockResolvedValue([]);

      await expect(
        service.getStoreReservationByCode('store_1', 'abc123'),
      ).rejects.toMatchObject({ response: { code: 'RESERVATION_NOT_FOUND' } });
      await expect(
        service.getStoreReservationByCode('store_1', 'ab-12'),
      ).rejects.toMatchObject({
        response: { code: 'INVALID_RESERVATION_CODE' },
      });
      expect(prisma.reservations.findMany).toHaveBeenCalledTimes(1);
    });
  });
});
