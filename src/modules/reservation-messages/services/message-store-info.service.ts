import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/database/prisma.service';
import { toNameTranslations } from '../../reservations/services/reservation-mail-store';
import { todayYmdKst } from '../../stores/utils/special-hours.util';
import {
  getStoreOpenState,
  OPEN_STATE_LOOKAHEAD_DAYS,
  StoreOpenState,
} from '../../stores/utils/store-open-state.util';

const DAY_MS = 24 * 60 * 60 * 1000;

export type MessageStoreInfo = {
  name: string;
  nameTranslations: ReturnType<typeof toNameTranslations>;
  openState: StoreOpenState;
};

/** 대화와 알림에 필요한 매장 이름·영업 상태. 매장이 여럿이어도 조회는 한 묶음이다. */
@Injectable()
export class MessageStoreInfoService {
  constructor(private readonly prisma: PrismaService) {}

  async load(
    storeIds: string[],
    now: Date = new Date(),
  ): Promise<Map<string, MessageStoreInfo>> {
    const today = new Date(`${todayYmdKst(now)}T00:00:00.000Z`);
    const [stores, holidays] = await Promise.all([
      this.prisma.stores.findMany({
        where: { id: { in: [...new Set(storeIds)] } },
        select: {
          id: true,
          business_name: true,
          store_operating_hours: true,
          store_translations: {
            where: { field: 'business_name' },
            select: { locale: true, text: true },
          },
        },
      }),
      this.prisma.public_holidays.findMany({
        where: {
          date: {
            gte: today,
            lte: new Date(today.getTime() + OPEN_STATE_LOOKAHEAD_DAYS * DAY_MS),
          },
        },
        select: { date: true },
      }),
    ]);
    const holidayDates = new Set(
      holidays.map(({ date }) => date.toISOString().slice(0, 10)),
    );

    return new Map(
      stores.map((store) => [
        store.id,
        {
          name: store.business_name,
          nameTranslations: toNameTranslations(store.store_translations),
          openState: getStoreOpenState(
            store.store_operating_hours,
            holidayDates,
            now,
          ),
        },
      ]),
    );
  }
}
