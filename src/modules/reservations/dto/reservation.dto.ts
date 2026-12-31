import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  reservations_payment_status,
  reservations_requested_storage_type,
  reservations_status,
} from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  emptyToUndefined,
  optionalDateString,
  optionalNumber,
} from '../../../common/transformers/legacy-input.transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { RESERVATION_LOCALES } from '../reservation.constants';

export class ReservationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  storeId!: string;

  @ApiPropertyOptional()
  customerId?: string | null;

  @ApiProperty()
  customerName!: string;

  @ApiProperty()
  phoneNumber!: string;

  @ApiPropertyOptional()
  email?: string | null;

  @ApiPropertyOptional({ example: 'ko' })
  locale?: string | null;

  @ApiProperty({ enum: reservations_status })
  status!: reservations_status | null;

  @ApiProperty()
  startTime!: Date;

  @ApiPropertyOptional()
  endTime?: Date | null;

  @ApiProperty()
  requestTime!: Date;

  @ApiProperty()
  duration!: number;

  @ApiProperty()
  bagCount!: number;

  @ApiProperty()
  price!: number;

  @ApiPropertyOptional()
  message?: string | null;

  @ApiPropertyOptional()
  storageId?: string | null;

  @ApiPropertyOptional()
  storageNumber?: string | null;

  @ApiPropertyOptional({ enum: reservations_requested_storage_type })
  storageType?: reservations_requested_storage_type | null;

  @ApiPropertyOptional({
    description:
      '같은 그룹(한 번에 생성된 멀티타입 예약)의 대표 예약 id입니다.',
  })
  groupId?: string | null;

  @ApiPropertyOptional()
  specialRequests?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description:
      '고객이 업로드한 짐 사진 URL 목록입니다 (그룹 대표 행에만 저장됨).',
  })
  luggageImageUrls?: string[];

  @ApiPropertyOptional({
    description: '고객이 짐 사진과 함께 남긴 메모입니다.',
  })
  luggageCustomerMemo?: string | null;

  @ApiPropertyOptional({ enum: reservations_payment_status })
  paymentStatus?: reservations_payment_status | null;

  @ApiPropertyOptional()
  paymentMethod?: string | null;

  @ApiPropertyOptional()
  createdAt?: Date | null;

  @ApiPropertyOptional()
  actualStartTime?: Date | null;

  @ApiPropertyOptional()
  actualEndTime?: Date | null;

  @ApiPropertyOptional({
    description:
      '손님 메시지가 매장의 답을 기다리는지(F-031). 매장 예약 목록에만 있습니다.',
  })
  needsReply?: boolean;
}

export class ReservationListResponseDto {
  @ApiProperty({ type: [ReservationResponseDto] })
  items!: ReservationResponseDto[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;
}

export class CreateReservationDto {
  @ApiPropertyOptional({
    description: '매장 인증이 없는 내부 호출 호환용입니다.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  storeId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(255)
  customerName!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(20)
  phoneNumber!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ default: 'ko', enum: RESERVATION_LOCALES })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(5)
  @IsIn(RESERVATION_LOCALES)
  locale?: string;

  @ApiProperty()
  @Transform(optionalDateString)
  @IsDateString()
  startTime!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(optionalDateString)
  @IsDateString()
  endTime?: string;

  @ApiProperty()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  @Max(24 * 30)
  duration!: number;

  @ApiProperty()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  bagCount!: number;

  @ApiPropertyOptional({ name: 'price' })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  specialRequests?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  luggageImageUrls?: string[];

  @ApiPropertyOptional({ default: 'card' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(optionalDateString)
  @IsDateString()
  requestTime?: string;

  @ApiProperty({ enum: reservations_requested_storage_type })
  @IsEnum(reservations_requested_storage_type)
  storageType!: reservations_requested_storage_type;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  customerId?: string;
}

export class CreateCustomerReservationDto extends CreateReservationDto {
  @ApiProperty()
  @IsString()
  @MaxLength(255)
  declare storeId: string;
}

export class ListStoreReservationsQueryDto {
  @ApiPropertyOptional({
    description:
      '기존 앱 호환용입니다. 인증 토큰의 storeId를 사용하므로 값은 무시됩니다.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  storeId?: string;

  @ApiPropertyOptional({ enum: reservations_status })
  @IsOptional()
  @IsEnum(reservations_status)
  status?: reservations_status;

  @ApiPropertyOptional({ example: '2026-04-27' })
  @IsOptional()
  @Transform(optionalDateString)
  @IsDateString({ strict: true })
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  customerId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class ListCustomerReservationsQueryDto {
  @ApiPropertyOptional({ enum: reservations_status })
  @IsOptional()
  @IsEnum(reservations_status)
  status?: reservations_status;

  @ApiPropertyOptional({ example: '2026-04-27' })
  @IsOptional()
  @Transform(optionalDateString)
  @IsDateString({ strict: true })
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  storeId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class UpdateReservationStatusDto {
  @ApiProperty({
    description:
      '예약 상태입니다. 기존 Express 호환을 위해 approved, active도 허용합니다.',
    example: 'confirmed',
  })
  @IsString()
  @MaxLength(30)
  status!: string;
}

export class StoreCheckinDto {
  @ApiPropertyOptional({ type: [String], default: [] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  photoUrls?: string[] = [];
}

export class UpdateLuggageOwnerMemoDto {
  @ApiProperty({
    maxLength: 500,
    description: '점주가 짐 확인 후 남기는 메모입니다.',
  })
  @IsString()
  @MaxLength(500)
  memo!: string;
}

export class ReservationStatusResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: reservations_status })
  status!: reservations_status;

  @ApiPropertyOptional()
  storageId?: string | null;

  @ApiPropertyOptional()
  storageNumber?: string | null;

  @ApiPropertyOptional({ type: [String] })
  photos?: string[];
}
