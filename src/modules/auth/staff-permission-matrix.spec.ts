import { Reflector } from '@nestjs/core';
import { StoreCouponPoliciesController } from '../coupons/store-coupon-policies.controller';
import { DashboardController } from '../dashboard/dashboard.controller';
import { StorePushDevicesController } from '../push/store-push-devices.controller';
import { StoreReservationMessagesController } from '../reservation-messages/store-reservation-messages.controller';
import { ReservationsController } from '../reservations/reservations.controller';
import { StoreReviewsController } from '../reviews/store-reviews.controller';
import { StaffAuthController } from '../staff/staff-auth.controller';
import { StoreStaffController } from '../staff/store-staff.controller';
import { StoragesController } from '../storages/storages.controller';
import { StoresController } from '../stores/stores.controller';
import { UploadsController } from '../uploads/uploads.controller';
import { STAFF_ALLOWED_KEY } from './decorators/staff-allowed.decorator';
import { AuthController } from './auth.controller';
import { OwnerStoresController } from './owner-stores.controller';

/**
 * 직원 권한표(PRD F-024)를 코드로 고정한다.
 * 점주 API를 추가·변경해서 이 표와 달라지면 실패한다 → PRD와 함께 의도적으로 갱신할 것.
 */
const STAFF_ALLOWED: Record<string, string[]> = {
  ReservationsController: [
    'createReservation',
    'getReservations',
    'getReservation',
    'getReservationByCode',
    'approveReservation',
    'updateReservationStatus',
    'storeCheckin',
    'markNoShow',
    'setLuggageOwnerMemo',
  ],
  StoresController: [
    'getProfile',
    'getStatus',
    'updateStatus',
    'openStore',
    'closeStore',
    'getSettings',
  ],
  StoragesController: ['listStorages', 'getStorage'],
  DashboardController: ['getSummary', 'getRealtime'],
  StoreReviewsController: ['listReviews', 'getStatistics'],
  StoreCouponPoliciesController: ['listPolicies', 'getPolicy'],
  UploadsController: ['presignForStore'],
  StaffAuthController: ['leave'],
  StoreStaffController: [],
  // 직원 기기도 새 예약·취소 푸시를 받는다
  StorePushDevicesController: ['register', 'unregister'],
  // 직원도 손님 메시지에 답한다(F-031)
  StoreReservationMessagesController: [
    'listAwaitingReply',
    'listMessages',
    'sendMessage',
  ],
  AuthController: [],
  // 다매장 목록·전환·추가는 점주 전용(F-026)
  OwnerStoresController: [],
};

const CONTROLLERS = [
  ReservationsController,
  StoresController,
  StoragesController,
  DashboardController,
  StoreReviewsController,
  StoreCouponPoliciesController,
  UploadsController,
  StaffAuthController,
  StoreStaffController,
  StorePushDevicesController,
  StoreReservationMessagesController,
  AuthController,
  OwnerStoresController,
];

const staffAllowedHandlers = (controller: { prototype: object }): string[] => {
  const reflector = new Reflector();
  const proto = controller.prototype as Record<string, unknown>;

  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor')
    .filter((name) =>
      reflector.get<boolean>(STAFF_ALLOWED_KEY, proto[name] as () => unknown),
    )
    .sort();
};

describe('직원 권한표 (F-024)', () => {
  it.each(CONTROLLERS.map((controller) => [controller.name, controller]))(
    '%s의 직원 허용 API가 PRD 권한표와 같다',
    (name, controller) => {
      expect(staffAllowedHandlers(controller)).toEqual(
        [...(STAFF_ALLOWED[name] ?? [])].sort(),
      );
    },
  );

  it('예약 거절·취소는 직원에게 열려 있지 않다', () => {
    const allowed = staffAllowedHandlers(ReservationsController);

    expect(allowed).not.toContain('rejectReservation');
    expect(allowed).not.toContain('cancelReservation');
  });
});
