import { buildReviewRequestMail } from './review-request-mail';
import {
  buildReservationCreatedMail,
  localizedStoreName,
} from './reservation-created-mail';

const base = {
  storeName: 'Sideway',
  customerName: 'Emma',
  reviewUrl: 'https://www.lifeistravel.io/en/review/r1?token=t',
};

describe('buildReviewRequestMail', () => {
  it.each(['ko', 'en', 'ja', 'zh'])(
    '%s: HTML with the review link and a text fallback',
    (locale) => {
      const m = buildReviewRequestMail({ ...base, locale });
      expect(m.html).toContain('<table');
      expect(m.html).toContain(base.reviewUrl);
      expect(m.text).toContain(base.reviewUrl);
    },
  );

  it.each(
    ['ko', 'en', 'ja', 'zh'].flatMap((l) => [
      [l, 'pickup_confirmed'],
      [l, 'neutral'],
    ]) as Array<[string, 'pickup_confirmed' | 'neutral']>,
  )(
    '%s %s: never claims the luggage was picked up or completed',
    (locale, variant) => {
      const m = buildReviewRequestMail({ ...base, locale, variant });
      expect(m.html + m.text).not.toMatch(
        /찾아가|완료|pickup|picked up|Completed|お引き取り|お受け取り|完了|取回|已完成/,
      );
    },
  );

  it('escapes HTML in the store name', () => {
    const m = buildReviewRequestMail({
      ...base,
      locale: 'en',
      storeName: '<b>x</b>',
    });
    expect(m.html).not.toContain('<b>x</b>');
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('localizedStoreName', () => {
  const tr = { en: 'Sideway', ja: 'サイドウェイ' };
  it('ko keeps the original, others use the translation, missing falls back', () => {
    expect(localizedStoreName('사이드웨이', tr, 'ko')).toBe('사이드웨이');
    expect(localizedStoreName('사이드웨이', tr, 'en')).toBe('Sideway');
    expect(localizedStoreName('사이드웨이', tr, 'zh')).toBe('사이드웨이');
    expect(localizedStoreName('사이드웨이', null, 'ja')).toBe('사이드웨이');
  });
});

describe('reservation mail store name', () => {
  const ctx = {
    reservationId: 'res-abc123',
    customerName: 'Emma',
    store: { name: '사이드웨이', nameTranslations: { en: 'Sideway' } },
    startTime: new Date('2026-12-20T03:00:00Z'),
    endTime: new Date('2026-12-20T09:00:00Z'),
    bagCount: 1,
    totalAmount: 6000,
  };
  it('en shows the translated name plus the Korean sign', () => {
    const m = buildReservationCreatedMail('a@b.c', { ...ctx, locale: 'en' });
    expect(m.html).toContain('<b>Sideway</b>');
    expect(m.text).toContain('Korean sign: 사이드웨이');
  });
  it('ko shows only the original name', () => {
    const m = buildReservationCreatedMail('a@b.c', { ...ctx, locale: 'ko' });
    expect(m.html).toContain('<b>사이드웨이</b>');
    expect(m.text).not.toContain('Korean sign');
  });
});
