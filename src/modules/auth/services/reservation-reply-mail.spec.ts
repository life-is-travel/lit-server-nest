import { buildReservationReplyMail } from './reservation-reply-mail';

const base = {
  reservationId: 'res_1',
  chatToken: 'chat-token',
  locale: 'ja',
  storeName: '빈마마파파',
  storeNameTranslations: { ja: 'ビンママパパ' },
  messages: ['はい、大丈夫です', '<b>1階</b>\n入口です'],
};

describe('buildReservationReplyMail', () => {
  it('손님 언어로 답장 전문과 대화 링크를 담는다', () => {
    const mail = buildReservationReplyMail(base);
    const link =
      'https://www.lifeistravel.io/ja/reservations/res_1/chat?token=chat-token';
    expect(mail.subject).toBe('[LIT] ビンママパパから返信が届きました');
    expect(mail.text).toContain('はい、大丈夫です');
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(link);
  });

  it('메시지의 HTML은 글자로만 보인다', () => {
    const { html } = buildReservationReplyMail(base);
    expect(html).not.toContain('<b>1階');
    expect(html).toContain('&lt;b&gt;1階&lt;/b&gt;<br>入口です');
  });

  it.each([
    ['ko', '빈마마파파에서 답장이 왔어요', 'io/reservations/'],
    ['en', '빈마마파파 replied to your message', 'io/en/reservations/'],
    ['zh', '빈마마파파回复了您的消息', 'io/zh/reservations/'],
  ])('%s 제목과 링크', (locale, heading, path) => {
    const mail = buildReservationReplyMail({
      ...base,
      locale,
      storeNameTranslations: undefined,
    });
    expect(mail.subject).toBe(`[LIT] ${heading}`);
    expect(mail.text).toContain(path);
  });
});
