import {
  CUSTOMER_QUICK_REPLIES,
  fillQuickReply,
  STORE_QUICK_REPLIES,
} from './quick-replies';

const LOCALES = ['ko', 'en', 'ja', 'zh'] as const;

describe('빠른 답장', () => {
  const all = [
    ...Object.entries(STORE_QUICK_REPLIES).map(
      ([code, { text }]) => [code, text] as const,
    ),
    ...Object.entries(CUSTOMER_QUICK_REPLIES),
  ];

  it.each(all)('%s: 4개 언어가 모두 있고 {time} 유무가 같다', (_code, text) => {
    for (const locale of LOCALES) {
      expect(text[locale].trim()).not.toBe('');
      expect(text[locale].includes('{time}')).toBe(text.ko.includes('{time}'));
    }
  });

  it('영업시간 안내는 오늘 마감 시각을 채우고, 마감이 없으면 보낼 수 없다', () => {
    const { text } = STORE_QUICK_REPLIES.closing_at;
    expect(fillQuickReply(text, '21:00')?.ko).toBe(
      '오늘은 21:00까지 영업해요. 그 전에 와 주시면 감사하겠습니다',
    );
    expect(fillQuickReply(text, null)).toBeNull();
  });
});
