/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { reservations_status, storages_status } from '@prisma/client';
import { ReservationAutoCompleteService } from './reservation-auto-complete.service';

const createService = () => {
  const tx = {
    reservations: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    storages: { updateMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
    // 커밋 후 리뷰 요청 대상 재조회
    reservations: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const notificationsService = { notifyCheckoutReview: jest.fn() };
  return {
    service: new ReservationAutoCompleteService(
      prisma as never,
      notificationsService as never,
    ),
    tx,
    prisma,
    notificationsService,
  };
};

const reviewRow = (id: string, group: string | null = null) => ({
  id,
  store_id: 'store_1',
  customer_name: 'Guest',
  customer_phone: 'guest@example.com',
  customer_email: 'guest@example.com',
  locale: 'en',
  qr_code: 'tok',
  reservation_group_id: group,
});

describe('ReservationAutoCompleteService', () => {
  it('completes overdue confirmed/in_progress reservations without touching actual_end_time', async () => {
    const { service, tx } = createService();
    tx.reservations.findMany.mockResolvedValue([
      { id: 'res_1', storage_id: 'storage_1' },
      { id: 'res_2', storage_id: null },
    ]);
    tx.reservations.updateMany.mockResolvedValue({ count: 2 });

    const result = await service.autoCompleteOverdue();

    const findArgs = tx.reservations.findMany.mock.calls[0][0];
    expect(findArgs.where.status.in).toEqual([
      reservations_status.confirmed,
      reservations_status.in_progress,
    ]);
    expect(findArgs.where.end_time.lt).toBeInstanceOf(Date);

    const updateArgs = tx.reservations.updateMany.mock.calls[0][0];
    expect(updateArgs.data.status).toBe(reservations_status.completed);
    expect(updateArgs.data).not.toHaveProperty('actual_end_time');
    // CAS: 스냅샷과 실제 상태 사이 변경(취소 등)된 행을 덮어쓰지 않도록 status 필터 필수
    expect(updateArgs.where.status.in).toEqual([
      reservations_status.confirmed,
      reservations_status.in_progress,
    ]);

    expect(tx.storages.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['storage_1'] } },
        data: expect.objectContaining({ status: storages_status.available }),
      }),
    );
    expect(result.completedCount).toBe(2);
  });

  it('does nothing when no reservation is overdue', async () => {
    const { service, tx } = createService();

    const result = await service.autoCompleteOverdue();

    expect(tx.reservations.updateMany).not.toHaveBeenCalled();
    expect(result.completedCount).toBe(0);
  });

  it('requests an auto_complete review only for checked-in reservations', async () => {
    const { service, tx, prisma, notificationsService } = createService();
    tx.reservations.findMany.mockResolvedValue([
      { id: 'res_in', storage_id: null, actual_start_time: new Date() },
      { id: 'res_noshow', storage_id: null, actual_start_time: null },
    ]);
    tx.reservations.updateMany.mockResolvedValue({ count: 2 });
    prisma.reservations.findMany.mockResolvedValue([reviewRow('res_in')]);

    await service.autoCompleteOverdue();

    const reviewQuery = prisma.reservations.findMany.mock.calls[0][0];
    expect(reviewQuery.where.id.in).toEqual(['res_in']);
    // 스냅샷~업데이트 사이 점주 체크아웃(actual_end_time 기록)된 행은 이미 발송됨 → 제외
    expect(reviewQuery.where.actual_end_time).toBeNull();
    expect(reviewQuery.where.status).toBe(reservations_status.completed);
    expect(notificationsService.notifyCheckoutReview).toHaveBeenCalledTimes(1);
    expect(notificationsService.notifyCheckoutReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'res_in' }),
      'auto_complete',
    );
  });

  it('does not request reviews when nothing was checked in', async () => {
    const { service, tx, prisma, notificationsService } = createService();
    tx.reservations.findMany.mockResolvedValue([
      { id: 'res_noshow', storage_id: null, actual_start_time: null },
    ]);
    tx.reservations.updateMany.mockResolvedValue({ count: 1 });

    await service.autoCompleteOverdue();

    expect(prisma.reservations.findMany).not.toHaveBeenCalled();
    expect(notificationsService.notifyCheckoutReview).not.toHaveBeenCalled();
  });

  it('sends one review request per reservation group', async () => {
    const { service, tx, prisma, notificationsService } = createService();
    tx.reservations.findMany.mockResolvedValue([
      { id: 'res_a', storage_id: null, actual_start_time: new Date() },
      { id: 'res_b', storage_id: null, actual_start_time: new Date() },
    ]);
    tx.reservations.updateMany.mockResolvedValue({ count: 2 });
    prisma.reservations.findMany.mockResolvedValue([
      reviewRow('res_a', 'grp_1'),
      reviewRow('res_b', 'grp_1'),
    ]);

    await service.autoCompleteOverdue();

    expect(notificationsService.notifyCheckoutReview).toHaveBeenCalledTimes(1);
  });

  it('keeps the auto-complete result when the review lookup fails', async () => {
    const { service, tx, prisma } = createService();
    tx.reservations.findMany.mockResolvedValue([
      { id: 'res_in', storage_id: null, actual_start_time: new Date() },
    ]);
    tx.reservations.updateMany.mockResolvedValue({ count: 1 });
    prisma.reservations.findMany.mockRejectedValue(new Error('db down'));
    jest
      .spyOn(
        (service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    await expect(service.autoCompleteOverdue()).resolves.toEqual({
      completedCount: 1,
    });
  });
});
