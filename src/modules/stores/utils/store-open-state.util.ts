import type { store_operating_hours } from '@prisma/client';
import { readSpecialHours, todayYmdKst } from './special-hours.util';

/** 다음 영업 시작을 찾을 때 내다보는 일수. 공휴일도 이 범위만큼 조회하면 된다. */
export const OPEN_STATE_LOOKAHEAD_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)/;

const WEEKDAYS = [
  { column: 'sunday', label: '일' },
  { column: 'monday', label: '월' },
  { column: 'tuesday', label: '화' },
  { column: 'wednesday', label: '수' },
  { column: 'thursday', label: '목' },
  { column: 'friday', label: '금' },
  { column: 'saturday', label: '토' },
] as const;

/** 자정부터 센 분. 마감 1440은 그날 24시 */
type Period = { open: number; close: number };

export type StoreOpenState = {
  isOpen: boolean;
  /** 지금 닫혀 있을 때 다음에 여는 시각. 14일 안에 없으면 null */
  nextOpenAt: Date | null;
  /** 오늘 마감 'HH:mm'. 오늘 쉬거나 24시간 영업이면 null */
  closesToday: string | null;
};

/**
 * 매장이 지금 영업 중인지 한국 시간으로 계산한다. 랜딩 `lib/store-hours.ts`와 같은 우선순위다:
 * 임시 휴무 > 특정 날짜 영업시간 > 공휴일 규칙 > 24시간 > 요일별 시간(브레이크타임은 여기에만 적용).
 * 영업시간 정보가 없으면 영업 중으로 본다(알림을 놓치지 않는 쪽).
 */
export const getStoreOpenState = (
  hours: store_operating_hours | null | undefined,
  publicHolidays: ReadonlySet<string>,
  now: Date = new Date(),
): StoreOpenState => {
  if (!hours) {
    return { isOpen: true, nextOpenAt: null, closesToday: null };
  }

  const today = todayYmdKst(now);
  const midnight = new Date(`${today}T00:00:00+09:00`).getTime();
  const minute = Math.floor((now.getTime() - midnight) / 60_000);
  const todayPeriods = periodsOn(hours, publicHolidays, today);
  const isOpen = todayPeriods.some(
    ({ open, close }) => minute >= open && minute <= close,
  );

  return {
    isOpen,
    nextOpenAt: isOpen
      ? null
      : findNextOpenAt(hours, publicHolidays, midnight, minute),
    closesToday: formatClose(todayPeriods),
  };
};

const findNextOpenAt = (
  hours: store_operating_hours,
  publicHolidays: ReadonlySet<string>,
  midnight: number,
  minute: number,
): Date | null => {
  for (let offset = 0; offset <= OPEN_STATE_LOOKAHEAD_DAYS; offset++) {
    const dayStart = midnight + offset * DAY_MS;
    const next = periodsOn(
      hours,
      publicHolidays,
      todayYmdKst(new Date(dayStart)),
    ).find(({ open }) => offset > 0 || open > minute);
    if (next) {
      return new Date(dayStart + next.open * 60_000);
    }
  }
  return null;
};

/** 그 날짜(한국)의 영업 구간. 쉬는 날은 빈 배열, 브레이크타임이 있으면 두 구간 */
const periodsOn = (
  hours: store_operating_hours,
  publicHolidays: ReadonlySet<string>,
  ymd: string,
): Period[] => {
  if (isTemporaryHoliday(hours, ymd)) {
    return [];
  }

  const special = readSpecialHours(hours.special_hours, ymd).find(
    (entry) => entry.date === ymd,
  );
  if (special) {
    return toPeriods(special.openTime, special.closeTime);
  }

  const holidayRule = publicHolidays.has(ymd)
    ? asRecord(hours.public_holiday_hours)
    : null;
  if (holidayRule?.isOperating === false) {
    return [];
  }
  // 시간이 비어 있는 공휴일 규칙은 "평소와 동일"이다.
  const holidayPeriods = toPeriods(
    holidayRule?.openTime,
    holidayRule?.closeTime,
  );
  if (holidayPeriods.length > 0) {
    return holidayPeriods;
  }

  if (hours.is_24_hours) {
    return [{ open: 0, close: MINUTES_PER_DAY }];
  }

  const { column, label } =
    WEEKDAYS[new Date(`${ymd}T00:00:00.000Z`).getUTCDay()];
  if (!hours[`${column}_operating`]) {
    return [];
  }
  return splitByBreak(
    toPeriods(
      timeColumnToString(hours[`${column}_open`]),
      timeColumnToString(hours[`${column}_close`]),
    ),
    asRecord(asRecord(hours.break_times)?.[label]),
  );
};

const isTemporaryHoliday = (
  hours: store_operating_hours,
  ymd: string,
): boolean => {
  const start = hours.holiday_start_date?.toISOString().slice(0, 10);
  if (!start) {
    return false;
  }
  const end = hours.holiday_end_date?.toISOString().slice(0, 10) ?? start;
  return start <= ymd && ymd <= end;
};

/** 마감이 '00:00'이거나 오픈보다 이르면 그날 24시까지로 본다. */
const toPeriods = (openTime: unknown, closeTime: unknown): Period[] => {
  const open = toMinutes(openTime);
  const close = toMinutes(closeTime);
  if (open === null || close === null) {
    return [];
  }
  return [{ open, close: close > open ? close : MINUTES_PER_DAY }];
};

const splitByBreak = (
  periods: Period[],
  breakTime: Record<string, unknown> | null,
): Period[] => {
  const start = toMinutes(breakTime?.start);
  const end = toMinutes(breakTime?.end);
  if (start === null || end === null || start >= end) {
    return periods;
  }
  return periods.flatMap(({ open, close }) =>
    start > open && end < close
      ? // 브레이크 시작 시각부터 쉬므로 앞 구간은 1분 전까지다.
        [
          { open, close: start - 1 },
          { open: end, close },
        ]
      : [{ open, close }],
  );
};

const formatClose = (periods: Period[]): string | null => {
  const last = periods.at(-1);
  if (!last || (last.open === 0 && last.close === MINUTES_PER_DAY)) {
    return null;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(last.close / 60))}:${pad(last.close % 60)}`;
};

/** Prisma TIME 값은 1970-01-01T11:00:00.000Z 모양이라 UTC로 읽어야 벽시계 시각이 된다. */
const timeColumnToString = (time: Date | null): string | null =>
  time ? time.toISOString().slice(11, 16) : null;

const toMinutes = (value: unknown): number | null => {
  const match = typeof value === 'string' ? TIME_PATTERN.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
