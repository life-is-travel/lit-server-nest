import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { stores, stores_business_type } from '@prisma/client';

const WEBHOOK_TIMEOUT_MS = 5_000;

type AlertStore = Pick<
  stores,
  | 'id'
  | 'business_name'
  | 'representative_name'
  | 'business_type'
  | 'business_number'
  | 'address'
  | 'detail_address'
  | 'phone_number'
  | 'store_phone_number'
>;

export type OwnerAlertEvent =
  | { kind: 'registered'; ownerEmail: string; store: AlertStore }
  | { kind: 'store_added'; ownerEmail: string; store: AlertStore }
  | { kind: 'withdrawn'; ownerEmail: string; storeNames: string[] }
  | { kind: 'store_closed'; ownerEmail: string; storeName: string };

type DiscordField = { name: string; value: string; inline?: boolean };

export interface DiscordEmbed {
  title: string;
  color: number;
  fields: DiscordField[];
  footer?: { text: string };
  timestamp: string;
}

const BUSINESS_TYPE_LABELS: Record<stores_business_type, string> = {
  RESTAURANT: '음식점',
  CAFE: '카페',
  CONVENIENCE_STORE: '편의점',
  TRAIN_STATION: '역',
  HOTEL: '숙박',
  SHOP: '상점',
  BEAUTY_SALON: '미용실',
  PHARMACY: '약국',
  PHOTO_STUDIO: '사진관',
  OTHER: '기타',
};

const orDash = (value: string | null | undefined): string =>
  value?.trim() ? value.trim() : '-';

const formatBusinessNumber = (value: string | null): string => {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 10
    ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
    : orDash(value);
};

const storeFields = (ownerEmail: string, store: AlertStore): DiscordField[] => [
  { name: '매장명', value: orDash(store.business_name), inline: true },
  { name: '대표자', value: orDash(store.representative_name), inline: true },
  {
    name: '업종',
    value: store.business_type
      ? BUSINESS_TYPE_LABELS[store.business_type]
      : '-',
    inline: true,
  },
  {
    name: '사업자번호',
    value: `${formatBusinessNumber(store.business_number)} (계속사업자 확인됨)`,
    inline: true,
  },
  { name: '점주 이메일', value: orDash(ownerEmail), inline: true },
  { name: '점주 연락처', value: orDash(store.phone_number), inline: true },
  { name: '매장 전화', value: orDash(store.store_phone_number), inline: true },
  {
    name: '주소',
    value: orDash(
      [store.address, store.detail_address].filter(Boolean).join(' '),
    ),
  },
  { name: '매장 ID', value: store.id },
];

/** 이벤트를 Discord embed 한 개로 만든다. */
export function buildOwnerAlertEmbed(event: OwnerAlertEvent): DiscordEmbed {
  const base = { timestamp: new Date().toISOString() };
  switch (event.kind) {
    case 'registered':
      return {
        ...base,
        title: `🎉 신규 점주 가입 — ${orDash(event.store.business_name)}`,
        color: 0x22c55e,
        fields: storeFields(event.ownerEmail, event.store),
        footer: { text: '점주 앱 회원가입 · 매장은 영업 종료 상태로 생성됨' },
      };
    case 'store_added':
      return {
        ...base,
        title: `🏪 매장 추가 — ${orDash(event.store.business_name)}`,
        color: 0x3b82f6,
        fields: storeFields(event.ownerEmail, event.store),
        footer: { text: '기존 점주가 매장을 하나 더 등록함' },
      };
    case 'withdrawn':
      return {
        ...base,
        title: '👋 점주 회원탈퇴',
        color: 0xef4444,
        fields: [
          { name: '점주 이메일', value: orDash(event.ownerEmail) },
          {
            name: `폐점된 매장 (${event.storeNames.length})`,
            value: event.storeNames.map(orDash).join('\n') || '-',
          },
        ],
      };
    case 'store_closed':
      return {
        ...base,
        title: `🚪 매장 폐점 — ${orDash(event.storeName)}`,
        color: 0xf97316,
        fields: [{ name: '점주 이메일', value: orDash(event.ownerEmail) }],
      };
  }
}

/**
 * 점주 가입·매장 추가·탈퇴·폐점을 운영팀 Discord 채널(DISCORD_SIGNUP_WEBHOOK_URL)에 알린다.
 * 알림이 실패해도 가입·탈퇴는 그대로 진행되어야 하므로 기다리지 않고 로그만 남긴다.
 */
@Injectable()
export class OwnerAlertService {
  private readonly logger = new Logger(OwnerAlertService.name);

  constructor(private readonly configService: ConfigService) {}

  notify(event: OwnerAlertEvent): void {
    this.send(event).catch((err: unknown) => {
      this.logger.error(`owner alert(${event.kind}) 실패: ${String(err)}`);
    });
  }

  async send(event: OwnerAlertEvent): Promise<void> {
    const webhookUrl = this.configService.get<string>(
      'DISCORD_SIGNUP_WEBHOOK_URL',
    );
    if (!webhookUrl) {
      this.logger.debug('DISCORD_SIGNUP_WEBHOOK_URL 미설정 — 점주 알림 스킵');
      return;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embeds: [buildOwnerAlertEmbed(event)] }),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Discord webhook ${res.status} ${res.statusText}`);
    }
  }
}
