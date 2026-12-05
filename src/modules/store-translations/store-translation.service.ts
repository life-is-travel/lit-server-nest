import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../common/database/prisma.service';
import type { StoreTranslator } from './claude-store-translator';
import {
  isEmptyPlan,
  planStoreTranslation,
  StoreSource,
  TranslationPlan,
} from './store-translation.plan';

export const STORE_TRANSLATOR = Symbol('STORE_TRANSLATOR');

/** 한 번 돌 때 번역할 최대 매장 수. 기존 매장을 한꺼번에 번역할 때 호출이 몰리지 않게 한다. */
export const STORES_PER_RUN = 3;
/** 번역에 실패한 매장은 이 시간이 지나야 다시 시도한다(같은 실패로 비용이 반복되지 않게). */
export const RETRY_AFTER_MS = 60 * 60 * 1000;

/**
 * 매장명·소개·주소를 영어·일본어·중국어로 자동 번역한다(F-028).
 * 가입·수정 경로마다 훅을 거는 대신 1분마다 원문과 번역을 비교해 빠졌거나 낡은 것만 번역한다.
 * 그래서 어느 경로(점주 앱·관리자·SQL)로 바뀌어도 놓치지 않고, 실패해도 다음 회차에 다시 잡힌다.
 */
@Injectable()
export class StoreTranslationService {
  private readonly logger = new Logger(StoreTranslationService.name);
  private running = false;
  private readonly failedAt = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORE_TRANSLATOR) private readonly translator: StoreTranslator,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'store-translation' })
  async runScheduled(): Promise<void> {
    if (!this.translator.enabled || this.running) {
      return;
    }
    this.running = true;
    try {
      await this.translatePending();
    } catch (err) {
      this.logger.error(`매장 번역 스케줄 실패: ${String(err)}`);
    } finally {
      this.running = false;
    }
  }

  async translatePending(
    now: number = Date.now(),
  ): Promise<{ translated: string[]; failed: string[] }> {
    const stores = await this.prisma.stores.findMany({
      where: { closed_at: null, is_test: false },
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        business_name: true,
        description: true,
        address: true,
        store_translations: {
          select: {
            field: true,
            locale: true,
            source_hash: true,
            source: true,
          },
        },
      },
    });

    const pending = stores
      .filter((store) => {
        const failedAt = this.failedAt.get(store.id);
        return failedAt === undefined || now - failedAt >= RETRY_AFTER_MS;
      })
      .map((store) => ({
        store,
        plan: planStoreTranslation(store, store.store_translations),
      }))
      .filter(({ plan }) => !isEmptyPlan(plan))
      .slice(0, STORES_PER_RUN);

    const translated: string[] = [];
    const failed: string[] = [];
    for (const { store, plan } of pending) {
      try {
        await this.applyPlan(store, plan);
        this.failedAt.delete(store.id);
        translated.push(store.id);
      } catch (err) {
        this.failedAt.set(store.id, now);
        failed.push(store.id);
        this.logger.error(
          `매장 번역 실패 store=${store.id}: ${String(err)} — ${RETRY_AFTER_MS / 60000}분 뒤 재시도`,
        );
      }
    }
    return { translated, failed };
  }

  private async applyPlan(
    store: StoreSource,
    plan: TranslationPlan,
  ): Promise<void> {
    const result =
      plan.translate.length > 0
        ? await this.translator.translate({
            storeName: store.business_name ?? store.id,
            fields: plan.translate.map(({ field, text }) => ({ field, text })),
          })
        : {};

    const now = new Date();
    const upserts = plan.translate.flatMap(({ field, hash, locales }) =>
      locales.map((locale) => {
        const text = result[field]?.[locale];
        if (!text) {
          throw new Error(`번역 결과에 ${field}.${locale}가 없음`);
        }
        return {
          where: {
            store_id_field_locale: { store_id: store.id, field, locale },
          },
          create: {
            store_id: store.id,
            field,
            locale,
            text,
            source_hash: hash,
            source: 'auto' as const,
          },
          update: { text, source_hash: hash, updated_at: now },
        };
      }),
    );

    await this.prisma.$transaction(
      async (tx) => {
        if (plan.clear.length > 0) {
          await tx.store_translations.deleteMany({
            where: {
              store_id: store.id,
              field: { in: plan.clear },
              source: 'auto',
            },
          });
        }
        for (const upsert of upserts) {
          await tx.store_translations.upsert(upsert);
        }
      },
      { timeout: 15_000 },
    );
  }
}
