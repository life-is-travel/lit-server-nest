import type { store_operating_hours } from '@prisma/client';
import { getStoreOpenState } from './store-open-state.util';

const time = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00.000Z`);
const kst = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00+09:00`);

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** 월~토 10:00~22:00, 일요일 휴무 */
const hours = (overrides: Record<string, unknown> = {}) =>
  ({
    ...Object.fromEntries(
      WEEKDAYS.flatMap((day) => [
        [`${day}_open`, time('10:00')],
        [`${day}_close`, time('22:00')],
        [`${day}_operating`, day !== 'sunday'],
      ]),
    ),
    is_24_hours: false,
    break_times: null,
    public_holiday_hours: null,
    special_hours: null,
    holiday_start_date: null,
    holiday_end_date: null,
    ...overrides,
  }) as unknown as store_operating_hours;

// 2026-10-09(금) 한글날, 2027-02-07(일) 설날
const HOLIDAYS = new Set(['2026-10-09', '2027-02-07']);
const stateAt = (
  overrides: Record<string, unknown>,
  ymd: string,
  hhmm: string,
) => getStoreOpenState(hours(overrides), HOLIDAYS, kst(ymd, hhmm));

describe('getStoreOpenState', () => {
  it('영업시간 정보가 없으면 영업 중으로 본다', () => {
    expect(getStoreOpenState(null, HOLIDAYS)).toEqual({
      isOpen: true,
      nextOpenAt: null,
      closesToday: null,
    });
  });

  it('요일별 영업시간을 한국 시간으로 판단한다', () => {
    expect(stateAt({}, '2026-10-08', '12:00')).toEqual({
      isOpen: true,
      nextOpenAt: null,
      closesToday: '22:00',
    });
    expect(stateAt({}, '2026-10-08', '22:00').isOpen).toBe(true);
    expect(stateAt({}, '2026-10-08', '22:01').isOpen).toBe(false);
  });

  it('다음에 여는 시각을 찾고 쉬는 요일은 건너뛴다', () => {
    expect(stateAt({}, '2026-10-08', '09:00').nextOpenAt).toEqual(
      kst('2026-10-08', '10:00'),
    );
    // 토요일 밤 → 일요일 휴무 → 월요일
    expect(stateAt({}, '2026-10-10', '23:00').nextOpenAt).toEqual(
      kst('2026-10-12', '10:00'),
    );
  });

  it('오늘 쉬면 오늘 마감 시각이 없다', () => {
    expect(stateAt({}, '2026-10-11', '12:00')).toMatchObject({
      isOpen: false,
      closesToday: null,
    });
  });

  describe('공휴일', () => {
    const closed = { public_holiday_hours: { isOperating: false } };
    const custom = {
      public_holiday_hours: {
        isOperating: true,
        openTime: '11:00',
        closeTime: '13:00',
      },
    };

    it('규칙이 없으면 평소와 같다', () => {
      expect(stateAt({}, '2026-10-09', '12:00').isOpen).toBe(true);
    });

    it('쉬는 규칙이면 24시간 매장도 닫혀 있다', () => {
      expect(stateAt(closed, '2026-10-09', '12:00').isOpen).toBe(false);
      expect(
        stateAt({ ...closed, is_24_hours: true }, '2026-10-09', '12:00').isOpen,
      ).toBe(false);
      expect(stateAt(closed, '2026-10-08', '12:00').isOpen).toBe(true);
    });

    it('공휴일 시간이 있으면 요일 시간과 브레이크타임 대신 쓴다', () => {
      const withBreak = {
        ...custom,
        break_times: { 금: { start: '12:00', end: '13:00' } },
      };
      expect(stateAt(withBreak, '2026-10-09', '10:30').isOpen).toBe(false);
      expect(stateAt(withBreak, '2026-10-09', '12:30').isOpen).toBe(true);
      expect(stateAt(withBreak, '2026-10-09', '15:00').isOpen).toBe(false);
      // 평소 쉬는 일요일이어도 공휴일 시간에는 연다
      expect(stateAt(custom, '2027-02-07', '12:00').isOpen).toBe(true);
      expect(stateAt(custom, '2026-10-11', '12:00').isOpen).toBe(false);
    });

    it('시간이 비어 있는 영업 규칙은 평소와 같다', () => {
      expect(
        stateAt(
          {
            public_holiday_hours: {
              isOperating: true,
              openTime: null,
              closeTime: null,
            },
          },
          '2026-10-09',
          '20:00',
        ).isOpen,
      ).toBe(true);
    });
  });

  it('브레이크타임에는 닫혀 있고 끝나는 시각에 다시 연다', () => {
    const withBreak = { break_times: { 금: { start: '12:00', end: '13:00' } } };
    expect(stateAt(withBreak, '2026-10-16', '11:59').isOpen).toBe(true);
    expect(stateAt(withBreak, '2026-10-16', '12:30')).toEqual({
      isOpen: false,
      nextOpenAt: kst('2026-10-16', '13:00'),
      closesToday: '22:00',
    });
    expect(stateAt(withBreak, '2026-10-16', '13:00').isOpen).toBe(true);
  });

  it('특정 날짜 영업시간이 공휴일·요일 시간보다 먼저다', () => {
    const special = {
      special_hours: [
        { date: '2026-10-09', openTime: '12:00', closeTime: '16:00' },
      ],
      public_holiday_hours: { isOperating: false },
    };
    expect(stateAt(special, '2026-10-09', '13:00')).toMatchObject({
      isOpen: true,
      closesToday: '16:00',
    });
    expect(stateAt(special, '2026-10-09', '17:00').isOpen).toBe(false);
  });

  it('임시 휴무가 가장 먼저이고 끝난 다음 날을 안내한다', () => {
    const vacation = {
      is_24_hours: true,
      holiday_start_date: new Date('2026-10-06T00:00:00.000Z'),
      holiday_end_date: new Date('2026-10-08T00:00:00.000Z'),
    };
    expect(stateAt(vacation, '2026-10-07', '12:00')).toEqual({
      isOpen: false,
      nextOpenAt: kst('2026-10-09', '00:00'),
      closesToday: null,
    });
  });

  it('24시간 매장은 늘 열려 있고 마감 시각이 없다', () => {
    expect(stateAt({ is_24_hours: true }, '2026-10-11', '03:00')).toEqual({
      isOpen: true,
      nextOpenAt: null,
      closesToday: null,
    });
  });

  it("마감 '00:00'은 그날 24시다", () => {
    expect(
      stateAt({ thursday_close: time('00:00') }, '2026-10-08', '23:30'),
    ).toMatchObject({ isOpen: true, closesToday: '24:00' });
  });
});
