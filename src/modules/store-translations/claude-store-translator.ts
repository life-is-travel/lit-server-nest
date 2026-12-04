import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  TRANSLATION_LOCALES,
  TranslatedField,
  TranslationLocale,
} from './store-translation.plan';

const DEFAULT_MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 8000;

/** 비용 로그용 단가(USD / 100만 토큰). 모르는 모델은 비용을 적지 않는다. */
const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
};

export type TranslationRequest = {
  storeName: string;
  fields: { field: TranslatedField; text: string }[];
};

export type TranslationResult = Partial<
  Record<TranslatedField, Record<TranslationLocale, string>>
>;

export interface StoreTranslator {
  readonly enabled: boolean;
  translate(request: TranslationRequest): Promise<TranslationResult>;
}

const FIELD_GUIDE: Record<TranslatedField, string> = {
  business_name:
    'store name. Keep it short like a sign. Translate meaningful Korean words (버터베이커리 → Butter Bakery / バターベーカリー / 黄油面包店); keep brand names already written in Latin letters as they are; romanize Korean proper nouns that have no meaning to translate (e.g. 연남 → Yeonnam). Branch names like "홍대점" become "Hongdae Branch" / "弘大店" / "弘大店".',
  description:
    'store introduction for travelers. Translate naturally and completely, keep the friendly tone and line breaks. Do not add information.',
  address:
    'Korean road-name address. en: standard English address order and official romanization (e.g. "서울 마포구 양화로 123" → "123 Yanghwa-ro, Mapo-gu, Seoul"). ja: keep Korean order, write place names in Japanese the way Japanese travel sites do (ソウル特別市 麻浦区 楊花路 123). zh: Simplified Chinese with Chinese place names (首尔特别市 麻浦区 杨花路 123). Keep numbers, building names in their common form, and floor info.',
};

const SYSTEM_PROMPT = `You translate store information for LIT, a luggage storage service where travelers leave their bags at local Korean shops (cafes, restaurants, pharmacies, etc.).
Translate from Korean into English (en), Japanese (ja), and Simplified Chinese (zh).
Key terms, translate consistently:
- 짐보관 = luggage storage / 荷物預かり / 行李寄存
- 보관소 = storage location / 預かり所 / 寄存点
- 매장 = store / 店舗 / 店铺
- 예약 = reservation / 予約 / 预约
Return only the translations. If a text is already in the target language, return it unchanged.`;

/** Claude API로 매장 정보를 번역한다. ANTHROPIC_API_KEY가 없으면 꺼져 있다. */
@Injectable()
export class ClaudeStoreTranslator implements StoreTranslator {
  private readonly logger = new Logger(ClaudeStoreTranslator.name);
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private client: Anthropic | null = null;

  constructor(configService: ConfigService) {
    this.apiKey =
      configService.get<string>('ANTHROPIC_API_KEY')?.trim() || undefined;
    this.model =
      configService.get<string>('STORE_TRANSLATION_MODEL')?.trim() ||
      DEFAULT_MODEL;
  }

  get enabled(): boolean {
    return Boolean(this.apiKey);
  }

  async translate(request: TranslationRequest): Promise<TranslationResult> {
    if (!this.apiKey) {
      throw new Error('ANTHROPIC_API_KEY 미설정');
    }
    this.client ??= new Anthropic({ apiKey: this.apiKey });

    const fieldNames = request.fields.map((f) => f.field);
    const localeSchema = {
      type: 'object',
      properties: Object.fromEntries(
        TRANSLATION_LOCALES.map((locale) => [locale, { type: 'string' }]),
      ),
      required: [...TRANSLATION_LOCALES],
      additionalProperties: false,
    };

    const userPrompt = [
      `Store: ${request.storeName}`,
      '',
      'Translate each field below. Field guide:',
      ...request.fields.map((f) => `- ${f.field}: ${FIELD_GUIDE[f.field]}`),
      '',
      'Fields (JSON, Korean source):',
      JSON.stringify(
        Object.fromEntries(request.fields.map((f) => [f.field, f.text])),
        null,
        2,
      ),
    ].join('\n');

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: Object.fromEntries(
              fieldNames.map((name) => [name, localeSchema]),
            ),
            required: fieldNames,
            additionalProperties: false,
          },
        },
      },
      messages: [{ role: 'user', content: userPrompt }],
    });

    this.logUsage(request.storeName, response.usage);

    if (response.stop_reason !== 'end_turn') {
      throw new Error(`번역 응답이 완료되지 않음: ${response.stop_reason}`);
    }
    const textBlock = response.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error('번역 응답에 text 블록이 없음');
    }
    return parseTranslationResult(textBlock.text, fieldNames);
  }

  private logUsage(
    storeName: string,
    usage: { input_tokens: number; output_tokens: number },
  ): void {
    const price = PRICE_PER_MTOK[this.model];
    const cost = price
      ? (usage.input_tokens * price.input +
          usage.output_tokens * price.output) /
        1_000_000
      : null;
    this.logger.log(
      `store translation usage store="${storeName}" model=${this.model} input=${usage.input_tokens} output=${usage.output_tokens}` +
        (cost !== null ? ` cost≈$${cost.toFixed(4)}` : ''),
    );
  }
}

/** 응답 JSON을 검사한다. 필드·언어가 빠졌거나 빈 문자열이면 실패로 본다. */
export function parseTranslationResult(
  raw: string,
  fields: TranslatedField[],
): TranslationResult {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const result: TranslationResult = {};

  for (const field of fields) {
    const value = parsed[field] as Record<string, unknown> | undefined;
    const locales = {} as Record<TranslationLocale, string>;
    for (const locale of TRANSLATION_LOCALES) {
      const text = value?.[locale];
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error(`번역 응답에 ${field}.${locale}가 없음`);
      }
      locales[locale] = text.trim();
    }
    result[field] = locales;
  }
  return result;
}
