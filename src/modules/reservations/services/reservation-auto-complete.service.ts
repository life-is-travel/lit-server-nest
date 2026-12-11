import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { reservations_status, storages_status } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';

/** 픽업 예정 후 이 시간이 지나면 자동 완료 처리한다. */
const AUTO_COMPLETE_GRACE_HOURS = 6;

const AUTO_COMPLETE_FROM: reservations_status[] = [
  reservations_status.confirmed,
  reservations_status.in_progress,
];

/**
 * 점주가 체크아웃을 누르지 않은 예약을 자동으로 completed 처리하는 안전망.
 * actual_end_time은 기록하지 않는다 — "점주 직접 확인" 예약과 구분하기 위함.
 *
 * 리뷰 요청(2026-12-10 변경): 체크인된(actual_start_time 있음 = 실제 방문) 건에만
 * source=auto_complete로 보낸다. 체크인도 안 된 건(노쇼 가능성)은 계속 보내지 않는다.
 */
@Injectable()
export class ReservationAutoCompleteService {
  private readonly logger = new Logger(ReservationAutoCompleteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleCron(): Promise<void> {
    try {
      const result = await this.autoCompleteOverdue();
      if (result.completedCount > 0) {
        this.logger.log({
          event: 'reservation.auto_completed',
          count: result.completedCount,
        });
      }
    } catch (err: unknown) {
      this.logger.error('자동 완료 cron 실패', err);
    }
  }

  async autoCompleteOverdue(): Promise<{ completedCount: number }> {
    const cutoff = new Date(
      Date.now() - AUTO_COMPLETE_GRACE_HOURS * 60 * 60 * 1000,
    );

    const { completedCount, checkedInIds } = await this.prisma.$transaction(
      async (tx) => {
        const overdue = await tx.reservations.findMany({
          where: {
            status: { in: AUTO_COMPLETE_FROM },
            end_time: { lt: cutoff },
          },
          select: { id: true, storage_id: true, actual_start_time: true },
        });

        if (!overdue.length) {
          return { completedCount: 0, checkedInIds: [] as string[] };
        }

        const storageIds = [
          ...new Set(
            overdue
              .map((row) => row.storage_id)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        if (storageIds.length) {
          await tx.storages.updateMany({
            where: { id: { in: storageIds } },
            data: { status: storages_status.available, updated_at: new Date() },
          });
        }

        // CAS: 스냅샷 이후 점주 액션으로 상태가 바뀐 행은 덮어쓰지 않는다
        const result = await tx.reservations.updateMany({
          where: {
            id: { in: overdue.map((row) => row.id) },
            status: { in: AUTO_COMPLETE_FROM },
          },
          data: {
            status: reservations_status.completed,
            updated_at: new Date(),
          },
        });

        return {
          completedCount: result.count,
          checkedInIds: overdue
            .filter((row) => row.actual_start_time)
            .map((row) => row.id),
        };
      },
    );

    if (checkedInIds.length) {
      await this.requestReviewsForCheckedIn(checkedInIds);
    }

    return { completedCount };
  }

  /**
   * 커밋 후 재조회해서 실제로 자동 완료된 행만 리뷰 요청한다.
   * 스냅샷과 업데이트 사이에 점주가 체크아웃한 행은 actual_end_time이 생기고
   * 이미 점주 경로로 발송됐으므로 제외(중복 발송 방지). 그룹 예약은 한 번만.
   * 실패는 로그로 흡수 — 자동 완료 자체를 되돌리지 않는다.
   */
  private async requestReviewsForCheckedIn(ids: string[]): Promise<void> {
    try {
      const rows = await this.prisma.reservations.findMany({
        where: {
          id: { in: ids },
          status: reservations_status.completed,
          actual_end_time: null,
        },
        select: {
          id: true,
          store_id: true,
          customer_name: true,
          customer_phone: true,
          customer_email: true,
          locale: true,
          qr_code: true,
          reservation_group_id: true,
        },
      });

      const seen = new Set<string>();
      for (const row of rows) {
        const key = row.reservation_group_id ?? row.id;
        if (seen.has(key)) continue;
        seen.add(key);
        this.notificationsService.notifyCheckoutReview(row, 'auto_complete');
      }

      if (seen.size > 0) {
        this.logger.log({
          event: 'reservation.auto_complete_review_requested',
          count: seen.size,
        });
      }
    } catch (err: unknown) {
      this.logger.error('자동 완료 리뷰 요청 실패', err);
    }
  }
}
