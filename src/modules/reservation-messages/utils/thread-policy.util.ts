import { reservations, reservations_status } from '@prisma/client';
import { ACTIVE_RESERVATION_STATUSES } from '../../reservations/reservation.constants';

/** 짐을 찾은 뒤 대화를 더 할 수 있는 시간 */
const OPEN_AFTER_COMPLETED_MS = 24 * 60 * 60 * 1000;

export type ThreadReservation = Pick<
  reservations,
  'chat_token' | 'status' | 'end_time' | 'actual_end_time' | 'updated_at'
>;

export type ThreadState = {
  open: boolean;
  /** 닫히는(닫힌) 시각. 진행 중인 예약이 있으면 정해지지 않아 null */
  closesAt: Date | null;
};

/** 예약 그룹의 대화방이 열려 있는지. 저장하지 않고 예약 상태에서 매번 계산한다. */
export const getThreadState = (
  rows: ThreadReservation[],
  now: Date = new Date(),
): ThreadState => {
  if (!rows.some((row) => row.chat_token)) {
    return { open: false, closesAt: null };
  }
  if (rows.some((row) => isActive(row.status))) {
    return { open: true, closesAt: null };
  }

  const completed = rows.filter(
    (row) => row.status === reservations_status.completed,
  );
  if (completed.length > 0) {
    // 자동 완료는 actual_end_time을 비워 두므로 예정 시각으로 대신한다.
    const closesAt = latest(
      completed.map((row) => row.actual_end_time ?? row.end_time),
    );
    if (closesAt) {
      closesAt.setTime(closesAt.getTime() + OPEN_AFTER_COMPLETED_MS);
    }
    return { open: closesAt !== null && now < closesAt, closesAt };
  }

  // 취소·거절·노쇼: 상태가 바뀐 때 닫혔다.
  return { open: false, closesAt: latest(rows.map((row) => row.updated_at)) };
};

const isActive = (status: reservations_status | null): boolean =>
  status !== null && ACTIVE_RESERVATION_STATUSES.includes(status);

const latest = (dates: (Date | null)[]): Date | null => {
  const times = dates.flatMap((date) => (date ? [date.getTime()] : []));
  return times.length > 0 ? new Date(Math.max(...times)) : null;
};
