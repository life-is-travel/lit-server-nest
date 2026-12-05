/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import type {
  StoreTranslator,
  TranslationRequest,
} from './claude-store-translator';
import { parseTranslationResult } from './claude-store-translator';
import { hashSource } from './store-translation.plan';
import {
  RETRY_AFTER_MS,
  STORES_PER_RUN,
  StoreTranslationService,
} from './store-translation.service';

type Row = {
  field: string;
  locale: string;
  source_hash: string;
  source: 'auto' | 'manual';
};

const makeStore = (id: string, rows: Row[] = []) => ({
  id,
  business_name: `매장 ${id}`,
  description: null,
  address: '서울 중구 세종대로 110',
  store_translations: rows,
});

const fakeTranslator = (overrides: Partial<StoreTranslator> = {}) => {
  const calls: TranslationRequest[] = [];
  const translate = jest.fn((request: TranslationRequest) => {
    calls.push(request);
    return Promise.resolve(
      Object.fromEntries(
        request.fields.map((f) => [
          f.field,
          { en: `EN ${f.text}`, ja: `JA ${f.text}`, zh: `ZH ${f.text}` },
        ]),
      ),
    );
  });
  const translator: StoreTranslator = {
    enabled: true,
    translate,
    ...overrides,
  };
  return { translator, calls, translate };
};

const setup = (
  stores: ReturnType<typeof makeStore>[],
  translator: StoreTranslator,
) => {
  const tx = {
    store_translations: {
      upsert: jest.fn().mockResolvedValue(undefined),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const prisma = {
    stores: { findMany: jest.fn().mockResolvedValue(stores) },
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<void>) =>
      callback(tx),
    ),
  };
  const service = new StoreTranslationService(prisma as never, translator);
  return { service, prisma, tx };
};

describe('StoreTranslationService', () => {
  it('폐점·테스트 매장을 빼고 조회해 빠진 번역을 저장한다', async () => {
    const { translator, calls, translate } = fakeTranslator();
    const { service, prisma, tx } = setup([makeStore('s1')], translator);

    const result = await service.translatePending();

    expect(prisma.stores.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { closed_at: null, is_test: false } }),
    );
    expect(result).toEqual({ translated: ['s1'], failed: [] });
    expect(calls[0].fields.map((f) => f.field)).toEqual([
      'business_name',
      'address',
    ]);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 15_000,
    });
    expect(translate.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.$transaction.mock.invocationCallOrder[0],
    );
    // 2필드 × 3언어
    expect(tx.store_translations.upsert).toHaveBeenCalledTimes(6);
    expect(tx.store_translations.upsert).toHaveBeenCalledWith({
      where: {
        store_id_field_locale: {
          store_id: 's1',
          field: 'address',
          locale: 'en',
        },
      },
      create: {
        store_id: 's1',
        field: 'address',
        locale: 'en',
        text: 'EN 서울 중구 세종대로 110',
        source_hash: hashSource('서울 중구 세종대로 110'),
        source: 'auto',
      },
      update: expect.objectContaining({
        text: 'EN 서울 중구 세종대로 110',
      }),
    });
  });

  it('번역이 최신인 매장은 Claude를 부르지 않는다', async () => {
    const { translator, translate } = fakeTranslator();
    const store = makeStore('s1');
    store.store_translations = ['business_name', 'address'].flatMap((field) =>
      ['en', 'ja', 'zh'].map((locale) => ({
        field,
        locale,
        source_hash: hashSource(store[field as 'address']),
        source: 'auto' as const,
      })),
    );
    const { service, prisma } = setup([store], translator);

    expect(await service.translatePending()).toEqual({
      translated: [],
      failed: [],
    });
    expect(translate).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it(`한 번에 최대 ${STORES_PER_RUN}개 매장만 번역한다`, async () => {
    const { translator } = fakeTranslator();
    const stores = ['a', 'b', 'c', 'd', 'e'].map((id) => makeStore(id));
    const { service } = setup(stores, translator);

    const result = await service.translatePending();
    expect(result.translated).toEqual(['a', 'b', 'c']);
  });

  it('실패한 매장은 1시간 동안 건너뛰고 그 뒤 다시 시도한다', async () => {
    const translate = jest
      .fn()
      .mockRejectedValueOnce(new Error('overloaded'))
      .mockResolvedValue({
        business_name: { en: 'a', ja: 'a', zh: 'a' },
        address: { en: 'b', ja: 'b', zh: 'b' },
      });
    const { service } = setup([makeStore('s1')], { enabled: true, translate });

    const t0 = 1_000_000;
    expect(await service.translatePending(t0)).toEqual({
      translated: [],
      failed: ['s1'],
    });
    expect(await service.translatePending(t0 + 60_000)).toEqual({
      translated: [],
      failed: [],
    });
    expect(await service.translatePending(t0 + RETRY_AFTER_MS)).toEqual({
      translated: ['s1'],
      failed: [],
    });
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it('키가 없으면(번역기 꺼짐) 스케줄이 DB도 조회하지 않는다', async () => {
    const { translator } = fakeTranslator({ enabled: false });
    const { service, prisma } = setup([makeStore('s1')], translator);

    await service.runScheduled();
    expect(prisma.stores.findMany).not.toHaveBeenCalled();
  });
});

describe('parseTranslationResult', () => {
  it('필드·언어별 번역을 꺼낸다', () => {
    const raw = JSON.stringify({
      business_name: {
        en: ' Butter Bakery ',
        ja: 'バターベーカリー',
        zh: '黄油面包店',
      },
    });
    expect(parseTranslationResult(raw, ['business_name'])).toEqual({
      business_name: {
        en: 'Butter Bakery',
        ja: 'バターベーカリー',
        zh: '黄油面包店',
      },
    });
  });

  it('언어가 빠졌거나 비어 있으면 실패로 본다', () => {
    const raw = JSON.stringify({ business_name: { en: 'x', ja: '', zh: 'y' } });
    expect(() => parseTranslationResult(raw, ['business_name'])).toThrow(
      'business_name.ja',
    );
  });
});
