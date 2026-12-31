import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  reservations_payment_status,
  reservations_status,
} from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { resolveOwnerPhone } from '../../../common/transformers/resolve-owner-phone.util';
import { NotificationsService } from '../../notifications/notifications.service';
import { ReservationStorageService } from '../../reservations/services/reservation-storage.service';
import { AdminCancelReservationResponseDto } from '../dto/admin-reservation.dto';

/** 짐을 맡기기 전 상태만 취소한다. 보관 중인 짐은 매장이 확인하고 처리한다. */
const CANCELLABLE_STATUSES: reservations_status[] = [
  reservations_status.pending,
  reservations_status.pending_approval,
  reservations_status.confirmed,
];
const ALREADY_CLOSED_STATUSES: reservations_status[] = [
  reservations_status.cancelled,
  reservations_status.rejected,
];

/** F-030 관리자 예약 취소 (docs/api/admin/reservations.md). */
@Injectable()
export class AdminReservationCancelService {
  private readonly logger = new Logger(AdminReservationCancelService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: ReservationStorageService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async cancel(
    adminId: string,
    reservationId: string,
  ): Promise<AdminCancelReservationResponseDto> {
    const { representative, groupId, cancelled } =
      await this.prisma.$transaction(async (tx) => {
        const found = await tx.reservations.findUnique({
          where: { id: reservationId },
        });
        if (!found) {
          throw new NotFoundException({
            code: 'RESERVATION_NOT_FOUND',
            message: '예약을 찾을 수 없습니다.',
          });
        }

        // 손님 취소와 같이 묶음 예약은 전체를 한 번에 취소한다.
        const members = found.reservation_group_id
          ? await tx.reservations.findMany({
              where: { reservation_group_id: found.reservation_group_id },
            })
          : [found];
        const open = members.filter(
          (row) => !row.status || !ALREADY_CLOSED_STATUSES.includes(row.status),
        );
        this.assertCancellable(open);

        if (open.length > 0) {
          // 읽은 뒤 매장이 체크인했을 수 있으므로 상태를 조건에 넣어 다시 확인한다.
          const updated = await tx.reservations.updateMany({
            where: {
              id: { in: open.map((row) => row.id) },
              status: { in: CANCELLABLE_STATUSES },
            },
            data: {
              status: reservations_status.cancelled,
              updated_at: new Date(),
            },
          });
          if (updated.count !== open.length) {
            throw this.notCancellable();
          }
          for (const row of open) {
            await this.storageService.releaseStorageIfAny(tx, row.storage_id);
          }
        }

        return {
          representative:
            members.find((row) => row.id === row.reservation_group_id) ?? found,
          groupId: found.reservation_group_id ?? found.id,
          cancelled: open,
        };
      });

    if (cancelled.length > 0) {
      this.logger.log({
        event: 'admin_reservation.cancelled',
        adminId,
        reservationId: groupId,
        storeId: representative.store_id,
        cancelledCount: cancelled.length,
      });
      void this.notifyStore(representative, cancelled.length).catch(
        (err: unknown) =>
          this.logger.error({
            event: 'admin_reservation.notify_failed',
            reservationId: groupId,
            err,
          }),
      );
    }

    return {
      id: representative.id,
      groupId,
      status: reservations_status.cancelled,
      cancelledCount: cancelled.length,
    };
  }

  private assertCancellable(
    rows: {
      status: reservations_status | null;
      payment_status: reservations_payment_status | null;
    }[],
  ): void {
    const blocked = rows.find(
      (row) => !row.status || !CANCELLABLE_STATUSES.includes(row.status),
    );
    if (blocked) {
      throw this.notCancellable({ currentStatus: blocked.status });
    }
    // 이 API는 환불하지 않는다. 결제된 예약을 취소만 하면 돈이 남는다.
    if (
      rows.some(
        (row) => row.payment_status === reservations_payment_status.paid,
      )
    ) {
      throw new ConflictException({
        code: 'ALREADY_PAID',
        message: '이미 결제된 예약입니다. 환불을 먼저 처리해 주세요.',
      });
    }
  }

  private notCancellable(details?: object): ConflictException {
    return new ConflictException({
      code: 'NOT_CANCELLABLE',
      message: '짐을 맡기기 전 예약만 취소할 수 있습니다.',
      ...(details ? { details } : {}),
    });
  }

  /** 손님 취소 때와 같은 점주 알림(알림톡·앱 푸시·Discord). 손님에게는 보내지 않는다. */
  private async notifyStore(
    row: Prisma.reservationsGetPayload<object>,
    cancelledCount: number,
  ): Promise<void> {
    const store = await this.prisma.stores.findUnique({
      where: { id: row.store_id },
      select: {
        business_name: true,
        notification_phone: true,
        notification_phones: true,
        phone_number: true,
      },
    });
    const extra = store?.notification_phones;
    await this.notificationsService.sendCancelNotification({
      reservationId: row.id,
      storeId: row.store_id,
      customerPhone: row.customer_phone ?? '',
      storeName: store?.business_name ?? '',
      ownerPhone: resolveOwnerPhone(
        store?.notification_phone,
        store?.phone_number,
      ),
      additionalOwnerPhones: Array.isArray(extra)
        ? extra.filter((phone): phone is string => typeof phone === 'string')
        : [],
      luggageType: row.requested_storage_type ?? 's',
      bagCount: row.bag_count ?? 1,
      startTime: row.start_time,
      cancelledCount,
    });
  }
}
