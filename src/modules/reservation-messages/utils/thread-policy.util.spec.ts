import { reservations_status } from '@prisma/client';
import { getThreadState, ThreadReservation } from './thread-policy.util';

const NOW = new Date('2026-12-31T03:00:00.000Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

const row = (
  overrides: Partial<ThreadReservation> = {},
): ThreadReservation => ({
  chat_token: 'chat-token',
  status: reservations_status.confirmed,
  end_time: hoursAgo(-5),
  actual_end_time: null,
  updated_at: hoursAgo(1),
  ...overrides,
});

describe('getThreadState', () => {
  it.each([reservations_status.confirmed, reservations_status.in_progress])(
    '%s 예약이 있으면 열려 있다',
    (status) => {
      expect(getThreadState([row({ status })], NOW)).toEqual({
        open: true,
        closesAt: null,
      });
    },
  );

  it('짐을 찾고 24시간 동안 열려 있다', () => {
    const completed = (actual_end_time: Date) =>
      getThreadState(
        [row({ status: reservations_status.completed, actual_end_time })],
        NOW,
      );
    expect(completed(hoursAgo(23))).toEqual({
      open: true,
      closesAt: hoursAgo(-1),
    });
    expect(completed(hoursAgo(24)).open).toBe(false);
  });

  it('자동 완료처럼 실제 종료 시각이 없으면 예정 시각을 쓴다', () => {
    expect(
      getThreadState(
        [row({ status: reservations_status.completed, end_time: hoursAgo(2) })],
        NOW,
      ),
    ).toEqual({ open: true, closesAt: hoursAgo(-22) });
  });

  it('그룹에서 하나라도 진행 중이면 열려 있다', () => {
    expect(
      getThreadState(
        [
          row({
            status: reservations_status.completed,
            actual_end_time: hoursAgo(48),
          }),
          row({ status: reservations_status.in_progress }),
        ],
        NOW,
      ).open,
    ).toBe(true);
  });

  it.each([
    reservations_status.cancelled,
    reservations_status.rejected,
    reservations_status.no_show,
  ])('%s 예약은 상태가 바뀐 때 닫혔다', (status) => {
    expect(getThreadState([row({ status })], NOW)).toEqual({
      open: false,
      closesAt: hoursAgo(1),
    });
  });

  it('대화 토큰이 없는 예약은 닫혀 있다', () => {
    expect(getThreadState([row({ chat_token: null })], NOW)).toEqual({
      open: false,
      closesAt: null,
    });
    expect(getThreadState([], NOW).open).toBe(false);
  });
});
