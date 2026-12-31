import type { ReservationLocale } from '../reservations/reservation.constants';

type Localized = Record<ReservationLocale, string>;
type StoreQuickReply = { label: string; text: Localized };

/**
 * 빠른 답장. 번역 API를 부르지 않고 여기 있는 문장을 그대로 보낸다.
 * 이미 보낸 메시지에는 문장이 저장돼 있으므로 문구는 고쳐도 되지만 코드 이름은 앱·랜딩과의 약속이다.
 */
export const STORE_QUICK_REPLIES: Record<string, StoreQuickReply> = {
  ok: {
    label: '네, 좋아요',
    text: {
      ko: '네, 좋습니다 😊',
      en: 'Yes, that works for us 😊',
      ja: 'はい、大丈夫です 😊',
      zh: '好的，没问题 😊',
    },
  },
  take_your_time: {
    label: '천천히 오세요',
    text: {
      ko: '네, 괜찮아요. 천천히 오세요 😊',
      en: 'No problem, take your time 😊',
      ja: '大丈夫ですよ。ゆっくりお越しください 😊',
      zh: '没关系，您慢慢来 😊',
    },
  },
  sorry: {
    label: '어려울 것 같아요',
    text: {
      ko: '죄송해요, 그건 어려울 것 같아요 ㅠㅠ',
      en: "Sorry, I'm afraid that won't be possible 😢",
      ja: '申し訳ありません、難しそうです 😢',
      zh: '不好意思，可能不太方便 😢',
    },
  },
  closing_at: {
    label: '영업시간 안내',
    text: {
      ko: '오늘은 {time}까지 영업해요. 그 전에 와 주시면 감사하겠습니다',
      en: "We're open until {time} today. Please come before then, thank you",
      ja: '本日は{time}まで営業しています。それまでにお越しいただけると助かります',
      zh: '今天营业到{time}，请在此之前过来，谢谢',
    },
  },
  thanks: {
    label: '감사 인사',
    text: {
      ko: '감사합니다. 이따 봬요 😊',
      en: 'Thank you! See you soon 😊',
      ja: 'ありがとうございます。お待ちしております 😊',
      zh: '谢谢，一会儿见 😊',
    },
  },
};

export const CUSTOMER_QUICK_REPLIES: Record<string, Localized> = {
  late: {
    ko: '조금 늦을 것 같아요',
    en: "I think I'll be a little late",
    ja: '少し遅れそうです',
    zh: '我可能会晚到一会儿',
  },
  come_early: {
    ko: '일찍 가도 되나요?',
    en: 'Can I come earlier?',
    ja: '早めに伺ってもいいですか？',
    zh: '我可以早点过去吗？',
  },
  pick_up_late: {
    ko: '짐을 더 늦게 찾아도 되나요?',
    en: 'Can I pick up my bags later?',
    ja: '荷物の受け取りが遅くなっても大丈夫ですか？',
    zh: '我可以晚点取行李吗？',
  },
  where_entrance: {
    ko: '입구가 어디예요?',
    en: 'Where is the entrance?',
    ja: '入口はどこですか？',
    zh: '入口在哪里？',
  },
};

/** {time}이 있는 문장은 오늘 마감 시각을 채운다. 오늘 마감이 없으면 보낼 수 없어 null */
export const fillQuickReply = (
  text: Localized,
  closesToday: string | null,
): Localized | null => {
  if (!text.ko.includes('{time}')) {
    return text;
  }
  if (!closesToday) {
    return null;
  }
  const fill = (value: string) => value.replace('{time}', closesToday);
  return {
    ko: fill(text.ko),
    en: fill(text.en),
    ja: fill(text.ja),
    zh: fill(text.zh),
  };
};
