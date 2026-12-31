/**
 * 매장 답장 알림 메일(F-031) — 제목·글자 본문·HTML 본문. 발송은 MailService.
 * 디자인은 예약 확인 메일(reservation-created-mail.ts)과 같은 틀(표 배치 + 인라인 스타일).
 */
import {
  FONT,
  buildReservationChatUrl,
  escapeHtml,
  localizedStoreName,
  resolveReservationMailLocale,
  type BuiltMail,
  type ReservationMailLocale,
  type ReservationMailStore,
} from './reservation-created-mail';

export type ReservationReplyMailParams = {
  reservationId: string;
  chatToken: string;
  locale: string;
  storeName: string;
  storeNameTranslations?: ReservationMailStore['nameTranslations'];
  /** 손님이 아직 못 본 답장(손님 언어), 오래된 순 */
  messages: string[];
};

type Copy = {
  heading: (store: string) => string;
  button: string;
  linkNote: string;
};

const COPY: Record<ReservationMailLocale, Copy> = {
  ko: {
    heading: (store) => `${store}에서 답장이 왔어요`,
    button: '대화 보기·답장하기',
    linkNote: '이 링크는 본인 예약 전용이에요. 다른 사람에게 보내지 마세요.',
  },
  en: {
    heading: (store) => `${store} replied to your message`,
    button: 'View and reply',
    linkNote: "This link is only for your booking. Please don't share it.",
  },
  ja: {
    heading: (store) => `${store}から返信が届きました`,
    button: 'メッセージを見る・返信する',
    linkNote:
      'このリンクはご本人の予約専用です。ほかの方に共有しないでください。',
  },
  zh: {
    heading: (store) => `${store}回复了您的消息`,
    button: '查看并回复',
    linkNote: '此链接仅供您的预约使用，请勿分享给他人。',
  },
};

export function buildReservationReplyMail(
  params: ReservationReplyMailParams,
): BuiltMail {
  const locale = resolveReservationMailLocale(params.locale);
  const copy = COPY[locale];
  const heading = copy.heading(
    localizedStoreName(params.storeName, params.storeNameTranslations, locale),
  );
  const chatUrl = buildReservationChatUrl(
    locale,
    params.reservationId,
    params.chatToken,
  );

  const text = [
    heading,
    '',
    ...params.messages.flatMap((message) => [message, '']),
    `${copy.button}: ${chatUrl}`,
    '',
    `(${copy.linkNote})`,
    '',
    'Life is Travel · contact@lifeistravel.io',
  ].join('\n');

  const font = `font-family:${FONT};`;
  const table =
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
  const bubbles = params.messages
    .map(
      (message) =>
        `${table} style="margin-top:10px"><tr><td bgcolor="#f5f8fe" style="border-radius:12px;padding:12px 14px;${font}font-size:15px;color:#1a1a1a;line-height:1.55">` +
        `${escapeHtml(message).replace(/\n/g, '<br>')}</td></tr></table>`,
    )
    .join('');
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#f1efea">' +
    `${table} bgcolor="#f1efea"><tr><td align="center" style="padding:20px 12px">` +
    `${table} style="max-width:520px;background:#ffffff;border-radius:14px"><tr><td style="padding:24px 22px">` +
    `<div style="${font}font-size:22px;font-weight:800;color:#1F6BD4;letter-spacing:1px">LIT</div>` +
    `<div style="${font}font-size:19px;font-weight:700;color:#1a1a1a;line-height:1.4;margin:18px 0 4px">${escapeHtml(heading)}</div>` +
    bubbles +
    `${table} style="margin-top:16px"><tr><td align="center" bgcolor="#1F6BD4" style="border-radius:10px">` +
    `<a href="${escapeHtml(chatUrl)}" target="_blank" style="display:block;padding:14px 12px;${font}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">${escapeHtml(copy.button)}</a>` +
    '</td></tr></table>' +
    `<div style="${font}font-size:12px;color:#888888;margin-top:12px">${escapeHtml(copy.linkNote)}</div>` +
    `<div style="${font}font-size:11px;color:#aaaaaa;margin-top:16px;border-top:1px solid #eeeeee;padding-top:10px">Life is Travel · contact@lifeistravel.io · lifeistravel.io</div>` +
    '</td></tr></table></td></tr></table></body></html>';

  return { subject: `[LIT] ${heading}`, text, html };
}
