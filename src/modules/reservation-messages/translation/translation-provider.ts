import type { ReservationLocale } from '../../reservations/reservation.constants';

export const TRANSLATION_PROVIDER = Symbol('TRANSLATION_PROVIDER');

/** 번역 엔진을 바꿀 때 이 인터페이스만 구현하면 된다. 실패하면 예외를 던진다. */
export interface TranslationProvider {
  readonly enabled: boolean;
  translate(text: string, target: ReservationLocale): Promise<string>;
}
