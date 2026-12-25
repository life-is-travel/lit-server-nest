import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import { FROZEN_STORAGE_PRICES } from '../../reservations/pricing/reservation-pricing.constants';
import {
  StoreBreakTimeDto,
  StoreBreakTimesDto,
  StoreDayHoursDto,
  StoreOperationSettingsDto,
  StoreSettingsResponseDto,
  StoreSpecialHoursDto,
  StoreStorageSettingsDto,
  UpdateStoreSettingsDto,
} from '../dto/store-settings.dto';
import { toStoreSettingsResponse } from '../mappers/store-settings.mapper';
import {
  isSpecialHours,
  MAX_SPECIAL_HOURS,
  readSpecialHours,
} from '../utils/special-hours.util';
import { StoreStorageSyncService } from './store-storage-sync.service';

type StoreSettingsRecord = Awaited<
  ReturnType<PrismaService['store_settings']['findUnique']>
>;

@Injectable()
export class StoreSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageSyncService: StoreStorageSyncService,
  ) {}

  async getSettings(storeId: string): Promise<StoreSettingsResponseDto> {
    await this.assertStoreExists(storeId);

    const [store, hours, settings] = await Promise.all([
      this.prisma.stores.findUnique({
        where: { id: storeId },
        select: { description: true },
      }),
      this.prisma.store_operating_hours.findUnique({
        where: { store_id: storeId },
      }),
      this.prisma.store_settings.findUnique({
        where: { store_id: storeId },
      }),
    ]);

    return toStoreSettingsResponse({
      storeId,
      storeDescription: store?.description,
      hours,
      settings,
    });
  }

  async updateSettings(
    storeId: string,
    dto: UpdateStoreSettingsDto,
  ): Promise<StoreSettingsResponseDto> {
    await this.assertStoreExists(storeId);

    await this.prisma.$transaction(
      async (tx) => {
        const existingSettings = await tx.store_settings.findUnique({
          where: { store_id: storeId },
        });

        const settingsData = this.buildSettingsData(dto, existingSettings);

        await tx.stores.update({
          where: { id: storeId },
          data: {
            has_completed_setup: true,
            ...(dto.basicInfo?.description !== undefined
              ? { description: dto.basicInfo.description.trim() }
              : {}),
            updated_at: new Date(),
          },
        });

        const savedSettings = await tx.store_settings.upsert({
          where: { store_id: storeId },
          create: {
            store_id: storeId,
            ...settingsData,
          },
          update: {
            ...settingsData,
            updated_at: new Date(),
          },
        });

        if (dto.operationSettings) {
          await this.upsertOperatingHours(tx, storeId, dto.operationSettings);
        }

        if (dto.storageSettings) {
          // 요청 DTO가 아니라 방금 저장된 행을 넘긴다 — 요청에 일부 규격만 담겨 있어도
          // 나머지 규격의 보관함이 강등되지 않는다.
          await this.storageSyncService.syncFromSettings(
            tx,
            storeId,
            savedSettings,
          );
        }
      },
      { timeout: 15000 },
    );

    return this.getSettings(storeId);
  }

  private buildSettingsData(
    dto: UpdateStoreSettingsDto,
    existingSettings: StoreSettingsRecord,
  ) {
    const storage = dto.storageSettings;
    const operation = dto.operationSettings;
    const totalSlots =
      storage !== undefined
        ? this.calculateTotalSlots(storage)
        : this.toNumber(operation?.totalSlots);

    return {
      store_photos:
        dto.basicInfo?.storePhotos !== undefined
          ? dto.basicInfo.storePhotos
          : (existingSettings?.store_photos ?? Prisma.JsonNull),
      reservation_wait_menu_item_ids:
        dto.reservationWaitMenuItemIds !== undefined
          ? dto.reservationWaitMenuItemIds
          : (existingSettings?.reservation_wait_menu_item_ids ??
            Prisma.JsonNull),
      total_slots: totalSlots ?? existingSettings?.total_slots ?? 20,
      daily_rate_threshold:
        this.toNumber(operation?.dailyRateThreshold) ??
        existingSettings?.daily_rate_threshold ??
        7,
      auto_approval:
        this.toBoolean(operation?.autoApproval) ??
        existingSettings?.auto_approval ??
        false,
      auto_overdue_notification:
        this.toBoolean(operation?.autoOverdueNotification) ??
        existingSettings?.auto_overdue_notification ??
        true,
      s_hourly_rate: FROZEN_STORAGE_PRICES.s,
      s_daily_rate: FROZEN_STORAGE_PRICES.s,
      s_hour_unit:
        this.toNumber(storage?.extraSmall?.hourUnit) ??
        existingSettings?.s_hour_unit ??
        1,
      s_max_capacity:
        this.toNumber(storage?.extraSmall?.maxCapacity) ??
        existingSettings?.s_max_capacity ??
        0,
      s_enabled: false,
      m_hourly_rate: FROZEN_STORAGE_PRICES.s,
      m_daily_rate: FROZEN_STORAGE_PRICES.s,
      m_hour_unit:
        this.toNumber(storage?.small?.hourUnit) ??
        existingSettings?.m_hour_unit ??
        1,
      m_max_capacity:
        this.toNumber(storage?.small?.maxCapacity) ??
        existingSettings?.m_max_capacity ??
        8,
      m_enabled:
        this.toBoolean(storage?.isSmallEnabled) ??
        existingSettings?.m_enabled ??
        true,
      l_hourly_rate: FROZEN_STORAGE_PRICES.m,
      l_daily_rate: FROZEN_STORAGE_PRICES.m,
      l_hour_unit:
        this.toNumber(storage?.medium?.hourUnit) ??
        existingSettings?.l_hour_unit ??
        1,
      l_max_capacity:
        this.toNumber(storage?.medium?.maxCapacity) ??
        existingSettings?.l_max_capacity ??
        3,
      l_enabled:
        this.toBoolean(storage?.isMediumEnabled) ??
        existingSettings?.l_enabled ??
        true,
      xl_hourly_rate: FROZEN_STORAGE_PRICES.l,
      xl_daily_rate: FROZEN_STORAGE_PRICES.l,
      xl_hour_unit:
        this.toNumber(storage?.large?.hourUnit) ??
        existingSettings?.xl_hour_unit ??
        1,
      xl_max_capacity:
        this.toNumber(storage?.large?.maxCapacity) ??
        existingSettings?.xl_max_capacity ??
        2,
      xl_enabled:
        this.toBoolean(storage?.isLargeEnabled) ??
        existingSettings?.xl_enabled ??
        true,
      special_hourly_rate: FROZEN_STORAGE_PRICES.l,
      special_daily_rate: FROZEN_STORAGE_PRICES.l,
      special_hour_unit:
        this.toNumber(storage?.special?.hourUnit) ??
        existingSettings?.special_hour_unit ??
        1,
      special_max_capacity:
        this.toNumber(storage?.special?.maxCapacity) ??
        existingSettings?.special_max_capacity ??
        0,
      special_enabled: false,
      refrigeration_enabled:
        this.toBoolean(storage?.refrigerationAvailable) ??
        existingSettings?.refrigeration_enabled ??
        false,
      refrigeration_hourly_rate: FROZEN_STORAGE_PRICES.s,
      refrigeration_daily_rate: FROZEN_STORAGE_PRICES.s,
      refrigeration_hour_unit:
        this.toNumber(storage?.refrigerationHourUnit) ??
        existingSettings?.refrigeration_hour_unit ??
        1,
      refrigeration_max_capacity:
        this.toNumber(storage?.refrigerationMaxCapacity) ??
        existingSettings?.refrigeration_max_capacity ??
        3,
      new_reservation_notification:
        this.toBoolean(dto.notificationSettings?.newReservationNotification) ??
        existingSettings?.new_reservation_notification ??
        true,
      checkout_reminder_notification:
        this.toBoolean(
          dto.notificationSettings?.checkoutReminderNotification,
        ) ??
        existingSettings?.checkout_reminder_notification ??
        true,
      overdue_notification:
        this.toBoolean(dto.notificationSettings?.overdueNotification) ??
        existingSettings?.overdue_notification ??
        true,
      system_notification:
        this.toBoolean(dto.notificationSettings?.systemNotification) ??
        existingSettings?.system_notification ??
        true,
      categories:
        dto.categories !== undefined
          ? this.normalizeCategories(dto.categories)
          : (existingSettings?.categories ?? Prisma.JsonNull),
    };
  }

  /** imageUrls가 있으면 대표 imageUrl을 맞추고, 예전 한 장만 있으면 배열로 올린다. */
  private normalizeMenuCategoryImages(
    category: Record<string, unknown>,
  ): Prisma.InputJsonObject {
    const items = Array.isArray(category.items)
      ? category.items.map((raw) => this.normalizeMenuItemImages(raw))
      : category.items;
    return { ...category, items } as Prisma.InputJsonObject;
  }

  private normalizeMenuItemImages(raw: unknown): unknown {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return raw;
    }
    const item = raw as Record<string, unknown>;
    const fromList = Array.isArray(item.imageUrls)
      ? item.imageUrls
          .filter((url): url is string => typeof url === 'string' && url.trim() !== '')
          .map((url) => url.trim())
      : [];
    const single =
      typeof item.imageUrl === 'string' && item.imageUrl.trim() !== ''
        ? item.imageUrl.trim()
        : '';
    const imageUrls = fromList.length > 0 ? fromList : single ? [single] : [];
    return {
      ...item,
      imageUrls,
      imageUrl: imageUrls[0] ?? null,
    };
  }

  private normalizeCategories(value: unknown): Prisma.InputJsonArray {
    const categories: Prisma.InputJsonObject[] = [];
    this.collectCategoryObjects(value, categories);
    return categories;
  }

  private collectCategoryObjects(
    value: unknown,
    categories: Prisma.InputJsonObject[],
  ): void {
    if (!Array.isArray(value)) {
      return;
    }

    for (const item of value) {
      if (Array.isArray(item)) {
        this.collectCategoryObjects(item, categories);
        continue;
      }

      if (item !== null && typeof item === 'object') {
        categories.push(this.normalizeMenuCategoryImages(item as Record<string, unknown>));
      }
    }
  }

  private async upsertOperatingHours(
    tx: Prisma.TransactionClient,
    storeId: string,
    operation: StoreOperationSettingsDto,
  ): Promise<void> {
    const existing = await tx.store_operating_hours.findUnique({
      where: { store_id: storeId },
    });
    const dailyHours = operation.dailyHours ?? {};
    const now = new Date();

    const data = {
      monday_open: this.resolveTime(dailyHours.월, existing?.monday_open),
      monday_close: this.resolveCloseTime(
        dailyHours.월,
        existing?.monday_close,
      ),
      monday_operating:
        this.toBoolean(dailyHours.월?.isOperating) ??
        existing?.monday_operating ??
        true,
      tuesday_open: this.resolveTime(dailyHours.화, existing?.tuesday_open),
      tuesday_close: this.resolveCloseTime(
        dailyHours.화,
        existing?.tuesday_close,
      ),
      tuesday_operating:
        this.toBoolean(dailyHours.화?.isOperating) ??
        existing?.tuesday_operating ??
        true,
      wednesday_open: this.resolveTime(dailyHours.수, existing?.wednesday_open),
      wednesday_close: this.resolveCloseTime(
        dailyHours.수,
        existing?.wednesday_close,
      ),
      wednesday_operating:
        this.toBoolean(dailyHours.수?.isOperating) ??
        existing?.wednesday_operating ??
        true,
      thursday_open: this.resolveTime(dailyHours.목, existing?.thursday_open),
      thursday_close: this.resolveCloseTime(
        dailyHours.목,
        existing?.thursday_close,
      ),
      thursday_operating:
        this.toBoolean(dailyHours.목?.isOperating) ??
        existing?.thursday_operating ??
        true,
      friday_open: this.resolveTime(dailyHours.금, existing?.friday_open),
      friday_close: this.resolveCloseTime(
        dailyHours.금,
        existing?.friday_close,
      ),
      friday_operating:
        this.toBoolean(dailyHours.금?.isOperating) ??
        existing?.friday_operating ??
        true,
      saturday_open: this.resolveTime(dailyHours.토, existing?.saturday_open),
      saturday_close: this.resolveCloseTime(
        dailyHours.토,
        existing?.saturday_close,
      ),
      saturday_operating:
        this.toBoolean(dailyHours.토?.isOperating) ??
        existing?.saturday_operating ??
        true,
      sunday_open: this.resolveTime(dailyHours.일, existing?.sunday_open),
      sunday_close: this.resolveCloseTime(
        dailyHours.일,
        existing?.sunday_close,
      ),
      sunday_operating:
        this.toBoolean(dailyHours.일?.isOperating) ??
        existing?.sunday_operating ??
        false,
      holiday_notice:
        operation.holidayNotice?.trim() ?? existing?.holiday_notice ?? null,
      holiday_start_date:
        operation.holidayStartDate !== undefined
          ? this.toDateOrNull(operation.holidayStartDate)
          : (existing?.holiday_start_date ?? null),
      holiday_end_date:
        operation.holidayEndDate !== undefined
          ? this.toDateOrNull(operation.holidayEndDate)
          : (existing?.holiday_end_date ?? null),
      break_times:
        operation.breakTimes !== undefined
          ? this.buildBreakTimes(operation.breakTimes)
          : (existing?.break_times ?? Prisma.DbNull),
      public_holiday_hours:
        operation.publicHoliday !== undefined
          ? this.buildPublicHoliday(operation.publicHoliday)
          : (existing?.public_holiday_hours ?? Prisma.DbNull),
      special_hours:
        operation.specialHours !== undefined
          ? this.buildSpecialHours(operation.specialHours)
          : (existing?.special_hours ?? Prisma.DbNull),
      is_24_hours:
        operation.is24Hours !== undefined
          ? operation.is24Hours
          : (existing?.is_24_hours ?? false),
      updated_at: now,
    };

    await tx.store_operating_hours.upsert({
      where: { store_id: storeId },
      create: {
        store_id: storeId,
        ...data,
        created_at: now,
      },
      update: data,
    });
  }

  private calculateTotalSlots(storage: StoreStorageSettingsDto): number {
    return (
      (this.toBoolean(storage.isSmallEnabled)
        ? (this.toNumber(storage.small?.maxCapacity) ?? 0)
        : 0) +
      (this.toBoolean(storage.isMediumEnabled)
        ? (this.toNumber(storage.medium?.maxCapacity) ?? 0)
        : 0) +
      (this.toBoolean(storage.isLargeEnabled)
        ? (this.toNumber(storage.large?.maxCapacity) ?? 0)
        : 0) +
      (this.toBoolean(storage.refrigerationAvailable)
        ? (this.toNumber(storage.refrigerationMaxCapacity) ?? 0)
        : 0)
    );
  }

  /** 요일별 브레이크타임을 JSON으로 정규화한다. 시작/종료가 모두 있고 start < end 인 요일만 저장. */
  private buildBreakTimes(
    breakTimes: StoreBreakTimesDto,
  ): Prisma.InputJsonValue | typeof Prisma.DbNull {
    const result: Record<string, { start: string; end: string }> = {};

    const entries = Object.entries(breakTimes) as Array<
      [string, StoreBreakTimeDto | null | undefined]
    >;

    for (const [day, entry] of entries) {
      const start = this.toTimeString(entry?.start);
      const end = this.toTimeString(entry?.end);
      if (!start || !end) {
        continue;
      }
      if (start >= end) {
        throw new BadRequestException(
          `${day}요일 브레이크타임 종료 시간은 시작 시간보다 늦어야 합니다.`,
        );
      }
      result[day] = { start, end };
    }

    return Object.keys(result).length > 0 ? result : Prisma.DbNull;
  }

  private buildPublicHoliday(
    day: StoreDayHoursDto,
  ): Prisma.InputJsonValue | typeof Prisma.DbNull {
    const isOperating = this.toBoolean(day.isOperating) ?? true;
    const openTime = this.toTimeString(day.openTime);
    const closeTime = this.toTimeString(day.closeTime);

    if (isOperating && openTime && closeTime && openTime >= closeTime) {
      throw new BadRequestException(
        '공휴일 마감 시간은 오픈 시간보다 늦어야 합니다.',
      );
    }

    return { isOperating, openTime, closeTime };
  }

  /**
   * operationSettings는 예전 앱 호환 때문에 DTO 중첩 검증을 하지 않으므로
   * (UpdateStoreSettingsDto에 @ValidateNested 없음) 형식까지 여기서 확인한다.
   */
  private buildSpecialHours(
    entries: StoreSpecialHoursDto[],
  ): Prisma.InputJsonValue | typeof Prisma.DbNull {
    if (!Array.isArray(entries) || entries.length > MAX_SPECIAL_HOURS) {
      throw new BadRequestException(
        `특정 날짜 영업시간은 최대 ${MAX_SPECIAL_HOURS}개까지 등록할 수 있습니다.`,
      );
    }

    const dates = new Set<string>();
    for (const entry of entries) {
      if (!isSpecialHours(entry)) {
        throw new BadRequestException(
          '특정 날짜 영업시간은 date(YYYY-MM-DD), openTime·closeTime(HH:mm)이 모두 필요합니다.',
        );
      }
      const { date, openTime, closeTime } = entry;
      if (dates.has(date)) {
        throw new BadRequestException(
          `${date} 영업시간이 두 번 들어 있습니다.`,
        );
      }
      dates.add(date);

      // 마감 00:00은 그날 24시
      if (closeTime !== '00:00' && openTime >= closeTime) {
        throw new BadRequestException(
          `${date} 마감 시간은 오픈 시간보다 늦어야 합니다.`,
        );
      }
    }

    const upcoming = readSpecialHours(entries).map((entry) => ({ ...entry }));
    return upcoming.length > 0 ? upcoming : Prisma.DbNull;
  }

  private resolveTime(
    day: StoreDayHoursDto | undefined,
    fallback: Date | null | undefined,
  ): Date | null {
    if (day?.openTime !== undefined) {
      return this.timeFromString(day.openTime);
    }

    return fallback ?? null;
  }

  private resolveCloseTime(
    day: StoreDayHoursDto | undefined,
    fallback: Date | null | undefined,
  ): Date | null {
    if (day?.closeTime !== undefined) {
      return this.timeFromString(day.closeTime);
    }

    return fallback ?? null;
  }

  private timeFromString(time: unknown): Date | null {
    const normalized = this.toTimeString(time);
    return normalized ? new Date(`1970-01-01T${normalized}:00.000Z`) : null;
  }

  private toNumber(value: unknown): number | undefined {
    if (value === '' || value === null || value === undefined) {
      return undefined;
    }

    if (typeof value === 'number') {
      return Number.isNaN(value) ? undefined : value;
    }

    const numericValue = Number(value);
    return Number.isNaN(numericValue) ? undefined : numericValue;
  }

  private toBoolean(value: unknown): boolean | undefined {
    if (value === '' || value === null || value === undefined) {
      return undefined;
    }

    if (typeof value === 'boolean') {
      return value;
    }

    if (typeof value === 'number') {
      return value !== 0;
    }

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'y'].includes(normalized)) {
        return true;
      }
      if (['false', '0', 'no', 'n'].includes(normalized)) {
        return false;
      }
    }

    return undefined;
  }

  private toDateOrNull(value: unknown): Date | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }

    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private toTimeString(value: unknown): string | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString().slice(11, 16);
    }

    const trimmed = String(value).trim();
    const strictTime = /^([01]\d|2[0-3]):[0-5]\d$/;
    const legacyTime = /^(\d|[01]\d|2[0-3]):([0-5]?\d)$/;
    const timeWithSeconds =
      /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/;

    if (strictTime.test(trimmed)) {
      return trimmed;
    }

    const legacyMatch = legacyTime.exec(trimmed);
    if (legacyMatch) {
      return `${legacyMatch[1].padStart(2, '0')}:${legacyMatch[2].padStart(2, '0')}`;
    }

    if (timeWithSeconds.test(trimmed)) {
      return trimmed.slice(0, 5);
    }

    const date = new Date(trimmed);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(11, 16);
    }

    return null;
  }

  private async assertStoreExists(storeId: string): Promise<void> {
    const store = await this.prisma.stores.findUnique({
      where: { id: storeId },
      select: { id: true },
    });

    if (!store) {
      throw new NotFoundException({
        code: 'STORE_NOT_FOUND',
        message: '점포를 찾을 수 없습니다.',
      });
    }
  }
}
