export interface SpecialHours {
  /** 'YYYY-MM-DD' (KST) */
  date: string;
  openTime: string;
  /** '00:00'은 그날 24시 */
  closeTime: string;
}

export const MAX_SPECIAL_HOURS = 30;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const todayYmdKst = (now: Date = new Date()): string =>
  new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);

/** 2026-02-30처럼 달력에 없는 날짜도 거른다 */
const isCalendarDate = (value: unknown): boolean => {
  if (typeof value !== 'string' || !YMD_PATTERN.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

const isTime = (value: unknown): boolean =>
  typeof value === 'string' && TIME_PATTERN.test(value);

export const isSpecialHours = (value: unknown): value is SpecialHours => {
  const entry = value as Partial<SpecialHours> | null | undefined;
  return (
    isCalendarDate(entry?.date) &&
    isTime(entry?.openTime) &&
    isTime(entry?.closeTime)
  );
};

/** 저장된 JSON에서 형식이 맞고 오늘(KST) 이후인 항목만 날짜순으로 꺼낸다. */
export const readSpecialHours = (
  value: unknown,
  todayYmd: string = todayYmdKst(),
): SpecialHours[] =>
  (Array.isArray(value) ? (value as unknown[]) : [])
    .filter(isSpecialHours)
    .filter((entry) => entry.date >= todayYmd)
    .map(({ date, openTime, closeTime }) => ({ date, openTime, closeTime }))
    .sort((a, b) => a.date.localeCompare(b.date));
