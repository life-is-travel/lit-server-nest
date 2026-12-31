import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../common/database/prisma.service';
import { getThreadState } from '../utils/thread-policy.util';

export const MESSAGE_RETENTION_DAYS = 90;
const BATCH_SIZE = 500;

/** 대화가 닫히고 90일이 지나면 대화방과 메시지를 함께 지운다(F-031). */
@Injectable()
export class ReservationMessageRetentionService {
  private readonly logger = new Logger(ReservationMessageRetentionService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('50 3 * * *', { timeZone: 'Asia/Seoul' })
  async handleCron(): Promise<void> {
    try {
      const count = await this.purgeExpired();
      if (count > 0) {
        this.logger.log({ event: 'reservation_message.purged', count });
      }
    } catch (err: unknown) {
      this.logger.error('예약 메시지 삭제 cron 실패', err);
    }
  }

  async purgeExpired(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(
      now.getTime() - MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    let deleted = 0;
    let cursor = '';

    for (;;) {
      // 닫힌 뒤에는 보낼 수 없으므로 마지막 메시지가 90일 안이면 볼 필요가 없다.
      const threads = await this.prisma.reservation_threads.findMany({
        where: {
          last_message_at: { lt: cutoff },
          reservation_id: { gt: cursor },
        },
        orderBy: { reservation_id: 'asc' },
        take: BATCH_SIZE,
        select: { reservation_id: true },
      });
      if (threads.length === 0) {
        return deleted;
      }
      const ids = threads.map((thread) => thread.reservation_id);
      const { count } = await this.prisma.reservation_threads.deleteMany({
        where: { reservation_id: { in: await this.findExpired(ids, cutoff) } },
      });
      deleted += count;
      cursor = ids[ids.length - 1];
    }
  }

  /** 예약이 지워진 대화방도 함께 정리한다. */
  private async findExpired(ids: string[], cutoff: Date): Promise<string[]> {
    const rows = await this.prisma.reservations.findMany({
      where: { reservation_group_id: { in: ids } },
      select: {
        reservation_group_id: true,
        chat_token: true,
        status: true,
        end_time: true,
        actual_end_time: true,
        updated_at: true,
      },
    });
    return ids.filter((id) => {
      const group = rows.filter((row) => row.reservation_group_id === id);
      const { open, closesAt } = getThreadState(group);
      return !open && (closesAt === null || closesAt < cutoff);
    });
  }
}
