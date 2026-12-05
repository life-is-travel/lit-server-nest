import {
  ExistingTranslation,
  hashSource,
  planStoreTranslation,
} from './store-translation.plan';

const store = {
  id: 'store_1',
  business_name: '버터베이커리',
  description: '홍대입구역 3번 출구 앞 빵집',
  address: '서울 마포구 양화로 123',
};

const rowsFor = (
  field: string,
  text: string,
  source: 'auto' | 'manual' = 'auto',
): ExistingTranslation[] =>
  ['en', 'ja', 'zh'].map((locale) => ({
    field,
    locale,
    source_hash: hashSource(text),
    source,
  }));

describe('planStoreTranslation', () => {
  it('번역이 하나도 없으면 원문이 있는 세 필드를 세 언어로 번역한다', () => {
    const plan = planStoreTranslation(store, []);

    expect(plan.clear).toEqual([]);
    expect(plan.translate.map((f) => f.field)).toEqual([
      'business_name',
      'description',
      'address',
    ]);
    expect(plan.translate[0].locales).toEqual(['en', 'ja', 'zh']);
    expect(plan.translate[0].hash).toBe(hashSource('버터베이커리'));
  });

  it('원문이 그대로면 아무것도 하지 않는다', () => {
    const existing = [
      ...rowsFor('business_name', store.business_name),
      ...rowsFor('description', store.description),
      ...rowsFor('address', store.address),
    ];

    expect(planStoreTranslation(store, existing)).toEqual({
      translate: [],
      clear: [],
    });
  });

  it('원문이 바뀐 필드만 다시 번역한다', () => {
    const existing = [
      ...rowsFor('business_name', '옛 이름'),
      ...rowsFor('description', store.description),
      ...rowsFor('address', store.address),
    ];

    const plan = planStoreTranslation(store, existing);
    expect(plan.translate.map((f) => f.field)).toEqual(['business_name']);
  });

  it('수동 번역은 원문이 바뀌어도 다시 번역하지 않는다', () => {
    const existing = [
      ...rowsFor('business_name', '옛 이름', 'manual'),
      ...rowsFor('description', store.description),
      ...rowsFor('address', store.address),
    ];

    expect(planStoreTranslation(store, existing).translate).toEqual([]);
  });

  it('일부 언어만 수동이면 나머지 언어만 번역한다', () => {
    const existing: ExistingTranslation[] = [
      {
        field: 'business_name',
        locale: 'en',
        source_hash: 'x',
        source: 'manual',
      },
    ];

    const plan = planStoreTranslation(
      { ...store, description: null, address: null },
      existing,
    );
    expect(plan.translate).toHaveLength(1);
    expect(plan.translate[0].locales).toEqual(['ja', 'zh']);
  });

  it('원문이 비면 자동 번역은 지우고 수동 번역은 남긴다', () => {
    const existing = [
      ...rowsFor('business_name', store.business_name),
      ...rowsFor('description', '옛 소개'),
      ...rowsFor('address', store.address, 'manual'),
    ];

    const plan = planStoreTranslation(
      { ...store, description: '  ', address: null },
      existing,
    );
    expect(plan.translate).toEqual([]);
    expect(plan.clear).toEqual(['description']);
  });
});
