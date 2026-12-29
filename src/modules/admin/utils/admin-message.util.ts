import { admin_messages_channel, admin_messages_kind } from '@prisma/client';
import type { ReservationMailLocale } from '../../auth/services/reservation-created-mail';

export type AdminMessageContact = {
  channel: admin_messages_channel;
  to: string;
};

/** 010 휴대폰이면 숫자 11자리, 아니면 null. +82 10… / +82-010… 표기도 받는다. */
export function toKoreanMobile(phone: string | null): string | null {
  const compact = (phone ?? '').replace(/[\s.-]/g, '');
  const local = compact.replace(/^\+82(?:0)?/, '0');
  return /^010\d{8}$/.test(local) ? local : null;
}

function toEmail(value: string | null): string | null {
  const email = (value ?? '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * 한국어 화면 예약은 010 번호, 외국어 화면 예약은 이메일을 받는다(이메일이 customer_phone에도 저장됨).
 * 010이 아닌 번호로는 문자를 보내지 않는다.
 */
export function resolveContact(row: {
  customer_phone: string;
  customer_email: string | null;
}): AdminMessageContact | null {
  const mobile = toKoreanMobile(row.customer_phone);
  if (mobile) return { channel: admin_messages_channel.sms, to: mobile };
  const email = toEmail(row.customer_email) ?? toEmail(row.customer_phone);
  return email ? { channel: admin_messages_channel.email, to: email } : null;
}

const INTL_LOCALE: Record<ReservationMailLocale, string> = {
  ko: 'ko-KR',
  en: 'en-US',
  ja: 'ja-JP',
  zh: 'zh-CN',
};

/** 한국 시간 "12월 30일 14:00" */
export function formatMessageTime(
  date: Date,
  locale: ReservationMailLocale,
): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    timeZone: 'Asia/Seoul',
    month: locale === 'en' ? 'short' : 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

/** 한 번에 치환한다 — 손님 이름에 {store} 같은 글자가 있어도 다시 치환되지 않는다. */
export function fillText(
  template: string,
  values: Record<'name' | 'store' | 'start' | 'end', string>,
): string {
  return template.replace(
    /\{(name|store|start|end)\}/g,
    (_match, key: keyof typeof values) => values[key],
  );
}

export const ADMIN_MESSAGE_MAIL_SUBJECTS: Record<
  admin_messages_kind,
  Record<ReservationMailLocale, string>
> = {
  custom: {
    ko: '[LIT] 예약 안내',
    en: '[LIT] About your reservation',
    ja: '[LIT] ご予約に関するお知らせ',
    zh: '[LIT] 预订相关通知',
  },
  cancel: {
    ko: '[LIT] 예약 취소 안내',
    en: '[LIT] Your reservation has been cancelled',
    ja: '[LIT] ご予約キャンセルのお知らせ',
    zh: '[LIT] 预订取消通知',
  },
  pickup: {
    ko: '[LIT] 짐 찾는 시각 안내',
    en: '[LIT] Your luggage pick-up time',
    ja: '[LIT] お荷物のお引き取り時間のご案内',
    zh: '[LIT] 取件时间通知',
  },
};
