import {
  reservations_payment_status,
  reservations_status,
} from '@prisma/client';
import { AdminReservationCancelService } from './admin-reservation-cancel.service';

const row = (over: object = {}) => ({
  id: 'r1',
  store_id: 's1',
  reservation_group_id: null,
  status: reservations_status.confirmed,
  payment_status: reservations_payment_status.pending,
  storage_id: null,
  customer_phone: '01000000000',
  requested_storage_type: 'm',
  bag_count: 1,
  start_time: new Date('2027-01-01T01:00:00Z'),
  ...over,
});

function setup(rows: ReturnType<typeof row>[], updatedCount?: number) {
  const tx = {
    reservations: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(rows.find((r) => r.id === where.id) ?? null),
      ),
      findMany: jest.fn().mockResolvedValue(rows),
      updateMany: jest.fn(({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve({ count: updatedCount ?? where.id.in.length }),
      ),
    },
  };
  const prisma = {
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
    stores: {
      findUnique: jest.fn().mockResolvedValue({
        business_name: '예시점',
        notification_phone: '01011112222',
        notification_phones: ['01033334444'],
        phone_number: null,
      }),
    },
  };
  const storage = { releaseStorageIfAny: jest.fn() };
  const notifications = {
    sendCancelNotification: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AdminReservationCancelService(
    prisma as never,
    storage as never,
    notifications as never,
  );
  return { service, tx, storage, notifications };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('AdminReservationCancelService', () => {
  it.each([
    reservations_status.pending,
    reservations_status.pending_approval,
    reservations_status.confirmed,
  ])('cancels a %s reservation and tells the store', async (status) => {
    const { service, storage, notifications } = setup([
      row({ status, storage_id: 'st1' }),
    ]);
    await expect(service.cancel('a1', 'r1')).resolves.toEqual({
      id: 'r1',
      groupId: 'r1',
      status: 'cancelled',
      cancelledCount: 1,
    });
    expect(storage.releaseStorageIfAny).toHaveBeenCalledWith(
      expect.anything(),
      'st1',
    );
    await flush();
    expect(notifications.sendCancelNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        storeId: 's1',
        ownerPhone: '01011112222',
        additionalOwnerPhones: ['01033334444'],
        cancelledCount: 1,
      }),
    );
  });

  it('cancels the open rows of a group from any member', async () => {
    const { service, tx } = setup([
      row({ id: 'g1', reservation_group_id: 'g1' }),
      row({ id: 'g2', reservation_group_id: 'g1' }),
      row({
        id: 'g3',
        reservation_group_id: 'g1',
        status: reservations_status.rejected,
      }),
    ]);
    await expect(service.cancel('a1', 'g2')).resolves.toMatchObject({
      id: 'g1',
      groupId: 'g1',
      cancelledCount: 2,
    });
    expect(tx.reservations.updateMany.mock.calls[0][0].where.id.in).toEqual([
      'g1',
      'g2',
    ]);
  });

  it('is safe to repeat: nothing changes and no one is told again', async () => {
    const { service, tx, notifications } = setup([
      row({ status: reservations_status.cancelled }),
    ]);
    await expect(service.cancel('a1', 'r1')).resolves.toMatchObject({
      cancelledCount: 0,
    });
    await flush();
    expect(tx.reservations.updateMany).not.toHaveBeenCalled();
    expect(notifications.sendCancelNotification).not.toHaveBeenCalled();
  });

  it.each([
    reservations_status.in_progress,
    reservations_status.completed,
    reservations_status.no_show,
  ])('refuses the whole group when a member is %s', async (status) => {
    const { service, tx } = setup([
      row({ id: 'g1', reservation_group_id: 'g1' }),
      row({ id: 'g2', reservation_group_id: 'g1', status }),
    ]);
    await expect(service.cancel('a1', 'g1')).rejects.toMatchObject({
      response: { code: 'NOT_CANCELLABLE', details: { currentStatus: status } },
    });
    expect(tx.reservations.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a paid reservation, because nothing is refunded here', async () => {
    const { service } = setup([
      row({ payment_status: reservations_payment_status.paid }),
    ]);
    await expect(service.cancel('a1', 'r1')).rejects.toMatchObject({
      response: { code: 'ALREADY_PAID' },
    });
  });

  it('rolls back when the store checks in at the same moment', async () => {
    const { service, storage, notifications } = setup([row()], 0);
    await expect(service.cancel('a1', 'r1')).rejects.toMatchObject({
      response: { code: 'NOT_CANCELLABLE' },
    });
    await flush();
    expect(storage.releaseStorageIfAny).not.toHaveBeenCalled();
    expect(notifications.sendCancelNotification).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown reservation', async () => {
    const { service } = setup([]);
    await expect(service.cancel('a1', 'nope')).rejects.toMatchObject({
      response: { code: 'RESERVATION_NOT_FOUND' },
    });
  });

  it('stays cancelled when the store notice fails', async () => {
    const { service, notifications } = setup([row()]);
    notifications.sendCancelNotification.mockRejectedValue(new Error('x'));
    await expect(service.cancel('a1', 'r1')).resolves.toMatchObject({
      cancelledCount: 1,
    });
    await flush();
  });
});
