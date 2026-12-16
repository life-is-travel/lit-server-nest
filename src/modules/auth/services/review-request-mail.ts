/**
 * 리뷰 요청 메일 — 제목·글자 본문·HTML 본문. 발송은 MailService.
 * 디자인은 예약 확인 메일(reservation-created-mail.ts)과 같은 틀(표 배치 + 인라인 스타일).
 *
 * 문구는 "이용은 어떠셨나요?" 하나뿐 — 점주 체크아웃이든 자동 완료든 손님이 실제로
 * 짐을 찾아갔는지는 서버가 확신할 수 없으므로 "찾아가셨습니다/완료" 같은 말을 쓰지 않는다(2026-12-17 사용자 결정).
 */
import {
  FONT,
  escapeHtml,
  resolveReservationMailLocale,
  type ReservationMailLocale,
} from './reservation-created-mail';

export type ReviewRequestMailParams = {
  locale: string;
  storeName: string;
  customerName: string;
  reviewUrl: string;
  /** 발송 경로(점주 체크아웃·자동 완료) — 로그용으로만 받고 메일 문구는 같다 */
  variant?: 'pickup_confirmed' | 'neutral';
};

type Copy = {
  subject: (store: string) => string;
  badge: string;
  heading: (store: string) => string;
  lead: (p: { name: string; store: string }) => string;
  ask: string;
  button: string;
  takes: string;
  linkNote: string;
  textLink: string;
};

const COPY: Record<ReservationMailLocale, Copy> = {
  ko: {
    subject: (s) => `[LIT] ${s} 이용은 어떠셨나요?`,
    badge: 'LIT 짐보관',
    heading: (s) => `${s} 이용은 어떠셨나요?`,
    lead: ({ name, store }) =>
      `${name}님, ${store}에서 LIT 짐보관을 이용해 주셔서 감사합니다.`,
    ask: '서비스가 어떠셨는지 들려주시면 다른 여행자에게 큰 도움이 됩니다.',
    button: '리뷰 남기기',
    takes: '별점만 눌러도 돼요 · 1분이면 충분해요',
    linkNote: '이 링크는 본인 예약 전용이며 14일간 유효합니다.',
    textLink: '리뷰 남기기',
  },
  en: {
    subject: (s) => `[LIT] How was your experience at ${s}?`,
    badge: 'LIT Luggage Storage',
    heading: (s) => `How was your experience at ${s}?`,
    lead: ({ name, store }) =>
      `Hi ${name}, thanks for storing your luggage with LIT at ${store}.`,
    ask: 'A quick review would help fellow travelers a lot.',
    button: 'Leave a review',
    takes: 'Just tap a star · takes about a minute',
    linkNote: 'This link is unique to your booking and valid for 14 days.',
    textLink: 'Leave a review',
  },
  ja: {
    subject: (s) => `[LIT] ${s}のご利用はいかがでしたか？`,
    badge: 'LIT 荷物預かり',
    heading: (s) => `${s}のご利用はいかがでしたか？`,
    lead: ({ name, store }) =>
      `${name}様、${store}でLITの荷物預かりをご利用いただきありがとうございました。`,
    ask: 'サービスのご感想をお聞かせいただけると、他の旅行者の大きな助けになります。',
    button: 'レビューを書く',
    takes: '星を選ぶだけでもOK・1分ほどで終わります',
    linkNote: 'このリンクはご本人の予約専用で、14日間有効です。',
    textLink: 'レビューを書く',
  },
  zh: {
    subject: (s) => `[LIT] 您在${s}的体验如何？`,
    badge: 'LIT 行李寄存',
    heading: (s) => `您在${s}的体验如何？`,
    lead: ({ name, store }) =>
      `${name}您好，感谢您在${store}使用LIT行李寄存服务。`,
    ask: '您的评价将为其他旅行者提供很大帮助。',
    button: '撰写评价',
    takes: '只选星级也可以・大约1分钟',
    linkNote: '此链接为您的预订专用，有效期14天。',
    textLink: '撰写评价',
  },
};

export function buildReviewRequestMail(p: ReviewRequestMailParams): {
  subject: string;
  text: string;
  html: string;
} {
  const locale = resolveReservationMailLocale(p.locale);
  const c = COPY[locale];
  const lead = c.lead({ name: p.customerName, store: p.storeName });

  const text = [
    lead,
    '',
    c.ask,
    '',
    c.textLink + ': ' + p.reviewUrl,
    '',
    '(' + c.linkNote + ')',
    '',
    'Life is Travel · contact@lifeistravel.io',
  ].join('\n');

  const e = escapeHtml;
  const f = 'font-family:' + FONT + ';';
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#f1efea">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1efea"><tr><td align="center" style="padding:20px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border-radius:14px"><tr><td style="padding:24px 22px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="' +
    f +
    'font-size:22px;font-weight:800;color:#1F6BD4;letter-spacing:1px">LIT</td>' +
    '<td align="right"><span style="display:inline-block;background:#e8f0fc;color:#164FA3;' +
    f +
    'font-size:12px;font-weight:700;padding:5px 10px;border-radius:99px">' +
    e(c.badge) +
    '</span></td>' +
    '</tr></table>' +
    '<div style="' +
    f +
    'font-size:19px;font-weight:700;color:#1a1a1a;line-height:1.4;margin:18px 0 10px">' +
    e(c.heading(p.storeName)) +
    '</div>' +
    '<div style="' +
    f +
    'font-size:14px;color:#444444;line-height:1.65">' +
    e(lead) +
    '<br>' +
    e(c.ask) +
    '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px"><tr><td align="center" bgcolor="#FFF8E1" style="border-radius:12px;padding:16px 12px 14px">' +
    '<a href="' +
    e(p.reviewUrl) +
    '" target="_blank" style="text-decoration:none;font-size:34px;letter-spacing:6px;color:#F5B800">★★★★★</a>' +
    '<div style="' +
    f +
    'font-size:12px;color:#9A6B00;margin-top:4px">' +
    e(c.takes) +
    '</div>' +
    '</td></tr></table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px"><tr><td align="center" bgcolor="#1F6BD4" style="border-radius:10px;border:1px solid #1F6BD4">' +
    '<a href="' +
    e(p.reviewUrl) +
    '" target="_blank" style="display:block;padding:14px 12px;' +
    f +
    'font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">' +
    e(c.button) +
    '</a>' +
    '</td></tr></table>' +
    '<div style="' +
    f +
    'font-size:12px;color:#888888;margin-top:12px">' +
    e(c.linkNote) +
    '</div>' +
    '<div style="' +
    f +
    'font-size:11px;color:#aaaaaa;margin-top:16px;border-top:1px solid #eeeeee;padding-top:10px">Life is Travel · contact@lifeistravel.io · lifeistravel.io</div>' +
    '</td></tr></table></td></tr></table></body></html>';

  return { subject: c.subject(p.storeName), text, html };
}
