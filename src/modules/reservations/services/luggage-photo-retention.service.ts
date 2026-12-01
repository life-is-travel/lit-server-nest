import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, reservations_status } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { R2StorageService } from '../../../common/storage/r2-storage.service';

/** 개인정보처리방침: 짐 반환(체크아웃) 후 30일이 지나면 짐 사진을 파기한다. */
export const LUGGAGE_PHOTO_RETENTION_DAYS = 30;
const BATCH_SIZE = 100;
const MAX_BATCHES_PER_RUN = 50;

/** 더 이상 짐을 맡고 있지 않은 예약 상태 */
const FINISHED_STATUSES: reservations_status[] = [
  reservations_status.completed,
  reservations_status.cancelled,
  reservations_status.no_show,
  reservations_status.rejected,
];

export type LuggagePhotoPurgeResult = {
  reservations: number;
  objects: number;
  failed: number;
};

/**
 * 체크아웃 후 30일이 지난 예약의 짐 사진을 R2와 DB에서 지운다(매일 새벽).
 *
 * - 기준 시각: 실제 체크아웃(actual_end_time). 점주가 체크아웃을 누르지 않아 자동 완료된
 *   예약이나 취소·노쇼는 예정 종료 시각(end_time)을 쓴다.
 * - R2 삭제가 하나라도 실패하면 그 예약의 URL을 남겨 다음 실행에서 다시 시도한다.
 * - 분쟁 보관: 아직 보관 표시 기능이 없다. 분쟁이 접수되면 운영자가 사진을 따로 내려받아 둔다.
 */
@Injectable()
export class LuggagePhotoRetentionService {
  private readonly logger = new Logger(LuggagePhotoRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2StorageService,
  ) {}

  @Cron('30 3 * * *', { timeZone: 'Asia/Seoul' })
  async handleCron(): Promise<void> {
    try {
      const result = await this.purgeExpired();
      if (result.reservations > 0 || result.failed > 0) {
        this.logger.log({ event: 'luggage_photo.purged', ...result });
      }
    } catch (err: unknown) {
      this.logger.error('짐 사진 파기 cron 실패', err);
    }
  }

  async purgeExpired(now = new Date()): Promise<LuggagePhotoPurgeResult> {
    const cutoff = new Date(
      now.getTime() - LUGGAGE_PHOTO_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const result: LuggagePhotoPurgeResult = {
      reservations: 0,
      objects: 0,
      failed: 0,
    };
    const failedIds: string[] = [];

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const rows = await this.prisma.reservations.findMany({
        where: {
          id: failedIds.length ? { notIn: failedIds } : undefined,
          status: { in: FINISHED_STATUSES },
          AND: [
            { luggage_image_urls: { not: Prisma.DbNull } },
            { luggage_image_urls: { not: Prisma.JsonNull } },
          ],
          OR: [
            { actual_end_time: { lte: cutoff } },
            { actual_end_time: null, end_time: { lte: cutoff } },
          ],
        },
        select: { id: true, luggage_image_urls: true },
        orderBy: { end_time: 'asc' },
        take: BATCH_SIZE,
      });
      if (rows.length === 0) break;

      for (const row of rows) {
        const deleted = await this.deleteObjects(
          row.id,
          row.luggage_image_urls,
        );
        if (deleted === null) {
          failedIds.push(row.id);
          result.failed += 1;
          continue;
        }

        await this.prisma.reservations.update({
          where: { id: row.id },
          data: { luggage_image_urls: Prisma.DbNull },
        });
        await this.prisma.notifications.updateMany({
          where: { related_id: row.id },
          data: { luggage_image_urls: Prisma.DbNull },
        });
        result.reservations += 1;
        result.objects += deleted;
      }

      if (rows.length < BATCH_SIZE) break;
    }

    return result;
  }

  /** 지운 오브젝트 수. 하나라도 실패하면 null(다음 실행에서 다시 시도). */
  private async deleteObjects(
    reservationId: string,
    urls: Prisma.JsonValue,
  ): Promise<number | null> {
    const keys = (Array.isArray(urls) ? urls : [])
      .filter((url): url is string => typeof url === 'string')
      .map((url) => this.r2.keyFromPublicUrl(url))
      .filter((key): key is string => key !== null);

    try {
      for (const key of keys) {
        await this.r2.delete(key);
      }
      return keys.length;
    } catch (err: unknown) {
      this.logger.warn({
        event: 'luggage_photo.purge_failed',
        reservationId,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }
}
