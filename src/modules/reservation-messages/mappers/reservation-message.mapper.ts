import {
  reservation_messages,
  reservation_messages_sender,
} from '@prisma/client';
import {
  normalizeReservationLocale,
  ReservationLocale,
} from '../../reservations/reservation.constants';
import {
  MessageResponseDto,
  QuickReplyDto,
} from '../dto/reservation-message.dto';
import {
  CUSTOMER_QUICK_REPLIES,
  fillQuickReply,
  STORE_QUICK_REPLIES,
} from '../quick-replies';

/** 받는 사람에게는 번역문을, 보낸 사람에게는 자기가 쓴 원문을 보여준다. */
export const toMessageResponse = (
  message: reservation_messages,
  viewer: reservation_messages_sender,
): MessageResponseDto => {
  const isOwn = message.sender === viewer;
  const translated = message.translated_body;

  return {
    id: Number(message.id),
    sender: message.sender,
    kind: message.quick_code ? 'quick' : 'text',
    text: isOwn ? message.body : (translated ?? message.body),
    original: !isOwn && translated !== null ? message.body : null,
    ...(viewer === 'store' ? { translated: isOwn ? translated : null } : {}),
    translateFailed: message.translate_status === 'failed',
    createdAt: message.created_at,
  };
};

/** 대화방의 받는 사람 언어. 매장은 항상 한국어로 쓰고 읽는다. */
export const recipientLocale = (
  sender: reservation_messages_sender,
  customerLocale: string | null,
): ReservationLocale =>
  sender === 'customer' ? 'ko' : normalizeReservationLocale(customerLocale);

export const toCustomerQuickReplies = (
  locale: ReservationLocale,
): QuickReplyDto[] =>
  Object.entries(CUSTOMER_QUICK_REPLIES).map(([code, text]) => ({
    code,
    text: text[locale],
  }));

export const toStoreQuickReplies = (
  customerLocale: ReservationLocale,
  closesToday: string | null,
): QuickReplyDto[] =>
  Object.entries(STORE_QUICK_REPLIES).flatMap(([code, { label, text }]) => {
    const filled = fillQuickReply(text, closesToday);
    return filled
      ? [
          {
            code,
            label,
            text: filled.ko,
            translated: customerLocale === 'ko' ? null : filled[customerLocale],
          },
        ]
      : [];
  });
