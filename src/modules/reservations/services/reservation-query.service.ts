import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, reservations, reservations_status } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { getKstDateRange } from '../../dashboard/utils/kst-date-range.util';
import { getThreadState } from '../../reservation-messages/utils/thread-policy.util';
import {
  ListCustomerReservationsQueryDto,
  ListStoreReservationsQueryDto,
  ReservationListResponseDto,
  ReservationResponseDto,
} from '../dto/reservation.dto';
import { toReservationResponse } from '../mappers/reservation.mapper';

/** 손님에게 보이는 예약번호: 예약 id 끝 6자리(대소문자 무시). landing·lit-store displayCode와 같은 규칙 */
const RESERVATION_CODE_PATTERN = /^[0-9a-z]{6}$/i;

/** 체크인·체크아웃을 앞둔 상태 — 번호가 겹치면 이 상태의 예약을 우선한다 */
const ACTIVE_STATUSES: reservations_status[] = [
  reservations_status.pending,
  reservations_status.pending_approval,
  reservations_status.confirmed,
  reservations_status.in_progress,
];

@Injectable()
export class ReservationQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async listStoreReservations(
    storeId: string,
    query: ListStoreReservationsQueryDto,
  ): Promise<ReservationListResponseDto> {
    const page = query.page;
    const limit = query.limit;
    const where = this.buildStoreReservationWhere(storeId, query);
    const [total, reservations] = await Promise.all([
      this.prisma.reservations.count({ where }),
      this.prisma.reservations.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    const awaitingReply = await this.findGroupsAwaitingReply(reservations);

    return {
      items: reservations.map((row) => ({
        ...toReservationResponse(row),
        needsReply: awaitingReply.has(row.reservation_group_id ?? row.id),
      })),
      page,
      limit,
      total,
    };
  }

  /** 마지막 메시지를 손님이 보낸 열린 대화의 그룹 번호. 목록 한 쪽에 조회 한 번이다. */
  private async findGroupsAwaitingReply(
    rows: reservations[],
  ): Promise<Set<string>> {
    const groupIds = new Set(
      rows
        .filter((row) => getThreadState([row]).open)
        .map((row) => row.reservation_group_id ?? row.id),
    );
    if (groupIds.size === 0) {
      return new Set();
    }
    const threads = await this.prisma.reservation_threads.findMany({
      where: { reservation_id: { in: [...groupIds] }, last_sender: 'customer' },
      select: { reservation_id: true },
    });
    return new Set(threads.map((thread) => thread.reservation_id));
  }

  async getStoreReservation(
    storeId: string,
    reservationId: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.findStoreReservationOrThrow(
      storeId,
      reservationId,
    );

    return toReservationResponse(reservation);
  }

  /**
   * 손님이 보여준 6자리 예약번호로 이 매장의 예약을 찾는다(QR 없이 수동 체크인).
   * 같은 매장에서 번호가 겹치면 진행 중 예약을 우선하고, 진행 중 예약끼리 겹치면 409.
   */
  async getStoreReservationByCode(
    storeId: string,
    code: string,
  ): Promise<ReservationResponseDto> {
    const normalized = code.trim().toLowerCase();
    if (!RESERVATION_CODE_PATTERN.test(normalized)) {
      throw new BadRequestException({
        code: 'INVALID_RESERVATION_CODE',
        message: '예약번호는 영문·숫자 6자리입니다.',
      });
    }

    const candidates = await this.prisma.reservations.findMany({
      where: { store_id: storeId, id: { endsWith: normalized } },
      orderBy: { start_time: 'desc' },
      take: 10,
    });

    const active = candidates.filter(
      (r) => r.status !== null && ACTIVE_STATUSES.includes(r.status),
    );
    if (active.length > 1) {
      throw new ConflictException({
        code: 'RESERVATION_CODE_AMBIGUOUS',
        message:
          '같은 번호의 예약이 여러 건입니다. 예약 목록에서 처리해 주세요.',
        details: { count: active.length },
      });
    }

    const reservation = active[0] ?? candidates[0];
    if (!reservation) {
      throw this.reservationNotFound();
    }

    return toReservationResponse(reservation);
  }

  async listCustomerReservations(
    customerId: string,
    query: ListCustomerReservationsQueryDto,
  ): Promise<ReservationListResponseDto> {
    const page = query.page;
    const limit = query.limit;
    const where = this.buildCustomerReservationWhere(customerId, query);
    const [total, reservations] = await Promise.all([
      this.prisma.reservations.count({ where }),
      this.prisma.reservations.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: reservations.map(toReservationResponse),
      page,
      limit,
      total,
    };
  }

  async getCustomerReservation(
    customerId: string,
    reservationId: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.findCustomerReservationOrThrow(
      customerId,
      reservationId,
    );

    return toReservationResponse(reservation);
  }

  async findStoreReservationOrThrow(storeId: string, reservationId: string) {
    const reservation = await this.prisma.reservations.findFirst({
      where: {
        id: reservationId,
        store_id: storeId,
      },
    });

    if (!reservation) {
      throw this.reservationNotFound();
    }

    return reservation;
  }

  async findCustomerReservationOrThrow(
    customerId: string,
    reservationId: string,
  ) {
    const reservation = await this.prisma.reservations.findFirst({
      where: {
        id: reservationId,
        customer_id: customerId,
      },
    });

    if (!reservation) {
      throw this.reservationNotFound();
    }

    return reservation;
  }

  reservationNotFound(): NotFoundException {
    return new NotFoundException({
      code: 'RESERVATION_NOT_FOUND',
      message: '예약을 찾을 수 없습니다.',
    });
  }

  private buildStoreReservationWhere(
    storeId: string,
    query: ListStoreReservationsQueryDto,
  ): Prisma.reservationsWhereInput {
    const dateRange = query.date
      ? getKstDateRange({ from: query.date, to: query.date }, 1)
      : null;

    return {
      store_id: storeId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(dateRange
        ? {
            start_time: {
              gte: dateRange.start,
              lt: dateRange.endExclusive,
            },
          }
        : {}),
    };
  }

  private buildCustomerReservationWhere(
    customerId: string,
    query: ListCustomerReservationsQueryDto,
  ): Prisma.reservationsWhereInput {
    const dateRange = query.date
      ? getKstDateRange({ from: query.date, to: query.date }, 1)
      : null;

    return {
      customer_id: customerId,
      ...(query.storeId ? { store_id: query.storeId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(dateRange
        ? {
            start_time: {
              gte: dateRange.start,
              lt: dateRange.endExclusive,
            },
          }
        : {}),
    };
  }
}
