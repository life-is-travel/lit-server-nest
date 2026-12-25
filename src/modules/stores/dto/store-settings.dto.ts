import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const LEGACY_TIME_PATTERN = /^(\d|[01]\d|2[0-3]):([0-5]?\d)$/;
const TIME_WITH_SECONDS_PATTERN =
  /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/;

const normalizeTimeValue = ({ value }: { value: unknown }): unknown => {
  if (value === '' || value === null || value === undefined) {
    return undefined;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(11, 16);
  }

  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();
  if (trimmed === '') {
    return undefined;
  }

  if (TIME_PATTERN.test(trimmed)) {
    return trimmed;
  }

  const legacyTime = LEGACY_TIME_PATTERN.exec(trimmed);
  if (legacyTime) {
    return `${legacyTime[1].padStart(2, '0')}:${legacyTime[2].padStart(2, '0')}`;
  }

  if (TIME_WITH_SECONDS_PATTERN.test(trimmed)) {
    return trimmed.slice(0, 5);
  }

  const date = new Date(trimmed);
  if (!Number.isNaN(date.getTime())) {
    return date.toISOString().slice(11, 16);
  }

  return trimmed;
};

export class StoreBasicInfoDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUrl({ require_protocol: true }, { each: true })
  storePhotos?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;
}

export class StoreDayHoursDto {
  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'openTime은 HH:mm 형식이어야 합니다.' })
  openTime?: string;

  @ApiPropertyOptional({ example: '22:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'closeTime은 HH:mm 형식이어야 합니다.' })
  closeTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isOperating?: boolean;
}

export class StoreSpecialHoursDto {
  @ApiProperty({ example: '2026-12-26', description: '적용할 날짜(KST)' })
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'date는 YYYY-MM-DD 형식이어야 합니다.',
  })
  date!: string;

  @ApiProperty({ example: '12:00' })
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'openTime은 HH:mm 형식이어야 합니다.' })
  openTime!: string;

  @ApiProperty({ example: '16:00', description: '00:00은 그날 24시' })
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'closeTime은 HH:mm 형식이어야 합니다.' })
  closeTime!: string;
}

export class StoreBreakTimeDto {
  @ApiPropertyOptional({ example: '15:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'start는 HH:mm 형식이어야 합니다.' })
  start?: string;

  @ApiPropertyOptional({ example: '17:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'end는 HH:mm 형식이어야 합니다.' })
  end?: string;
}

export class StoreBreakTimesDto {
  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  월?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  화?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  수?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  목?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  금?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  토?: StoreBreakTimeDto | null;

  @ApiPropertyOptional({ type: StoreBreakTimeDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimeDto)
  일?: StoreBreakTimeDto | null;
}

export class StoreDailyHoursDto {
  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  월?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  화?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  수?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  목?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  금?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  토?: StoreDayHoursDto;

  @ApiPropertyOptional({ type: StoreDayHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  일?: StoreDayHoursDto;
}

export class StoreOperatingDaysDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  월?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  화?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  수?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  목?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  금?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  토?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  일?: boolean;
}

export class StoreOperationSettingsDto {
  @ApiPropertyOptional({ type: StoreOperatingDaysDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreOperatingDaysDto)
  operatingDays?: StoreOperatingDaysDto;

  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'openTime은 HH:mm 형식이어야 합니다.' })
  openTime?: string;

  @ApiPropertyOptional({ example: '22:00' })
  @IsOptional()
  @Transform(normalizeTimeValue)
  @Matches(TIME_PATTERN, { message: 'closeTime은 HH:mm 형식이어야 합니다.' })
  closeTime?: string;

  @ApiPropertyOptional({ type: StoreDailyHoursDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDailyHoursDto)
  dailyHours?: StoreDailyHoursDto;

  @ApiPropertyOptional({
    type: StoreBreakTimesDto,
    description:
      '요일별 브레이크타임. 요일 값이 null이면 해당 요일 브레이크 없음',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreBreakTimesDto)
  breakTimes?: StoreBreakTimesDto;

  @ApiPropertyOptional({
    type: StoreDayHoursDto,
    description: '공휴일 전용 영업시간. isOperating=false면 공휴일 휴무',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreDayHoursDto)
  publicHoliday?: StoreDayHoursDto;

  @ApiPropertyOptional({
    type: [StoreSpecialHoursDto],
    description:
      '특정 날짜만 다른 영업시간. 생략하면 기존 값 유지, 빈 배열이면 모두 삭제',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => StoreSpecialHoursDto)
  specialHours?: StoreSpecialHoursDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  totalSlots?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  dailyRateThreshold?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoApproval?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoOverdueNotification?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  is24Hours?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  holidayNotice?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  holidayStartDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  holidayEndDate?: string;
}

export class StoreStorageSizeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  hourlyRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  dailyRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  hourUnit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  maxCapacity?: number;
}

export class StoreStorageSettingsDto {
  @ApiPropertyOptional({ type: StoreStorageSizeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreStorageSizeDto)
  extraSmall?: StoreStorageSizeDto;

  @ApiPropertyOptional({ type: StoreStorageSizeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreStorageSizeDto)
  small?: StoreStorageSizeDto;

  @ApiPropertyOptional({ type: StoreStorageSizeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreStorageSizeDto)
  medium?: StoreStorageSizeDto;

  @ApiPropertyOptional({ type: StoreStorageSizeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreStorageSizeDto)
  large?: StoreStorageSizeDto;

  @ApiPropertyOptional({ type: StoreStorageSizeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => StoreStorageSizeDto)
  special?: StoreStorageSizeDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isExtraSmallEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSmallEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isMediumEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isLargeEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSpecialEnabled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  refrigerationAvailable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  refrigerationHourlyFee?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  refrigerationDailyFee?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  refrigerationHourUnit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  refrigerationMaxCapacity?: number;
}

export class StoreNotificationSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  newReservationNotification?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  checkoutReminderNotification?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  overdueNotification?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  systemNotification?: boolean;
}

export class UpdateStoreSettingsDto {
  @ApiPropertyOptional({ type: StoreBasicInfoDto })
  @IsOptional()
  @IsObject()
  basicInfo?: StoreBasicInfoDto;

  @ApiPropertyOptional({ type: StoreOperationSettingsDto })
  @IsOptional()
  @IsObject()
  operationSettings?: StoreOperationSettingsDto;

  @ApiPropertyOptional({ type: StoreStorageSettingsDto })
  @IsOptional()
  @IsObject()
  storageSettings?: StoreStorageSettingsDto;

  @ApiPropertyOptional({ type: StoreNotificationSettingsDto })
  @IsOptional()
  @IsObject()
  notificationSettings?: StoreNotificationSettingsDto;

  @ApiPropertyOptional({ type: [Object] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => Object)
  categories?: unknown[];

  @ApiPropertyOptional({
    type: [String],
    description: '예약 확정 대기 화면에 노출할 메뉴 item id (최대 3)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  reservationWaitMenuItemIds?: string[];
}

export class StoreSettingsResponseDto {
  @ApiProperty()
  storeId!: string;

  @ApiProperty({ type: StoreBasicInfoDto })
  basicInfo!: StoreBasicInfoDto;

  @ApiPropertyOptional({ type: StoreOperationSettingsDto })
  operationSettings!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: StoreStorageSettingsDto })
  storageSettings!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: StoreNotificationSettingsDto })
  notificationSettings!: Record<string, unknown> | null;

  @ApiProperty({
    type: [Object],
    description:
      '메뉴 카테고리. items[].imageUrl은 대표 1장, imageUrls는 상품 사진 전체(하위 호환).',
  })
  categories!: unknown[];

  @ApiPropertyOptional({
    type: [String],
    description:
      '예약 확정 대기 화면에 노출할 메뉴 item id 목록 (최대 3). categories.items.id 참조.',
  })
  reservationWaitMenuItemIds?: string[];
}
