import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../common/database/prisma.service';

export const ADMIN_MESSAGE_BODY_RETENTION_DAYS = 90;

/** 손님 이름이 들어 있는 본문만 90일 뒤 비운다. 누가·언제·결과 기록은 남긴다. */
@Injectable()
export class AdminMessageRetentionService {
  private readonly logger = new Logger(AdminMessageRetentionService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('40 3 * * *', { timeZone: 'Asia/Seoul' })
  async handleCron(): Promise<void> {
    try {
      const count = await this.purgeExpired();
      if (count > 0) {
        this.logger.log({ event: 'admin_message.body_purged', count });
      }
    } catch (err: unknown) {
      this.logger.error('관리자 메시지 본문 파기 cron 실패', err);
    }
  }

  async purgeExpired(now = new Date()): Promise<number> {
    const cutoff = new Date(
      now.getTime() - ADMIN_MESSAGE_BODY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const { count } = await this.prisma.admin_messages.updateMany({
      where: { created_at: { lt: cutoff }, body: { not: null } },
      data: { body: null },
    });
    return count;
  }
}
