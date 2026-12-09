import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const HOOK_TIMEOUT_MS = 10_000;

/**
 * 매장이 폐점되면 랜딩(Vercel)을 다시 빌드시킨다.
 * 랜딩은 빌드 직전 영업 중 매장 목록을 받아 폐점 매장을 정적 페이지·가이드 목록에서 뺀다.
 * LANDING_DEPLOY_HOOK_URL(Vercel Deploy Hook)이 없으면 건너뛴다 — 그때는 다음 랜딩 배포에 반영된다.
 * 폐점은 그대로 진행되어야 하므로 기다리지 않고 로그만 남긴다.
 */
@Injectable()
export class LandingRebuildService {
  private readonly logger = new Logger(LandingRebuildService.name);

  constructor(private readonly configService: ConfigService) {}

  request(reason: string): void {
    this.trigger(reason).catch((err: unknown) => {
      this.logger.error(`landing rebuild(${reason}) 실패: ${String(err)}`);
    });
  }

  async trigger(reason: string): Promise<void> {
    const hookUrl = this.configService
      .get<string>('LANDING_DEPLOY_HOOK_URL')
      ?.trim();
    if (!hookUrl) {
      this.logger.debug('LANDING_DEPLOY_HOOK_URL 미설정 — 랜딩 재빌드 스킵');
      return;
    }

    const res = await fetch(hookUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(HOOK_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Vercel deploy hook ${res.status} ${res.statusText}`);
    }
    this.logger.log(`landing rebuild 요청됨: ${reason}`);
  }
}
