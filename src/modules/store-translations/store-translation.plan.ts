import { createHash } from 'crypto';

/** 번역하는 stores 컬럼. 고객 화면에 나오는 것만 번역한다. */
export const TRANSLATED_FIELDS = [
  'business_name',
  'description',
  'address',
] as const;
export type TranslatedField = (typeof TRANSLATED_FIELDS)[number];

/** zh는 중국어 간체 */
export const TRANSLATION_LOCALES = ['en', 'ja', 'zh'] as const;
export type TranslationLocale = (typeof TRANSLATION_LOCALES)[number];

export type StoreSource = { id: string } & Record<
  TranslatedField,
  string | null
>;

export type ExistingTranslation = {
  field: string;
  locale: string;
  source_hash: string;
  source: 'auto' | 'manual';
};

export type FieldToTranslate = {
  field: TranslatedField;
  text: string;
  hash: string;
  /** 자동 번역을 써도 되는 언어(수동 번역이 있는 언어는 빠진다) */
  locales: TranslationLocale[];
};

export type TranslationPlan = {
  translate: FieldToTranslate[];
  /** 원문이 비어서 지울 자동 번역의 필드 */
  clear: TranslatedField[];
};

export const hashSource = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/**
 * 매장 원문과 저장된 번역을 비교해 무엇을 (다시) 번역할지 정한다.
 * - 번역이 없거나, 자동 번역인데 원문 해시가 달라진 언어만 번역한다.
 * - 수동 번역은 원문이 바뀌어도 건드리지 않는다.
 */
export function planStoreTranslation(
  store: StoreSource,
  existing: ExistingTranslation[],
): TranslationPlan {
  const plan: TranslationPlan = { translate: [], clear: [] };

  for (const field of TRANSLATED_FIELDS) {
    const text = store[field]?.trim() ?? '';
    const rows = existing.filter((row) => row.field === field);

    if (!text) {
      if (rows.some((row) => row.source === 'auto')) {
        plan.clear.push(field);
      }
      continue;
    }

    const hash = hashSource(text);
    const locales = TRANSLATION_LOCALES.filter((locale) => {
      const row = rows.find((r) => r.locale === locale);
      if (!row) return true;
      return row.source === 'auto' && row.source_hash !== hash;
    });

    if (locales.length > 0) {
      plan.translate.push({ field, text, hash, locales });
    }
  }

  return plan;
}

export const isEmptyPlan = (plan: TranslationPlan): boolean =>
  plan.translate.length === 0 && plan.clear.length === 0;
