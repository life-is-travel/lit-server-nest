import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { stores_business_type } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ListCustomerStoresQueryDto {
  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;
}

export class CustomerStoreResponseDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional()
  slug!: string | null;

  @ApiProperty()
  businessName!: string;

  @ApiPropertyOptional()
  description!: string | null;

  @ApiPropertyOptional()
  phoneNumber!: string | null;

  @ApiPropertyOptional()
  ownerPhone!: string | null;

  @ApiPropertyOptional()
  address!: string | null;

  @ApiPropertyOptional()
  latitude!: number | null;

  @ApiPropertyOptional()
  longitude!: number | null;

  @ApiPropertyOptional({ enum: stores_business_type })
  businessType!: stores_business_type | null;

  @ApiProperty({ type: [Object] })
  reviews!: Record<string, unknown>[];

  @ApiPropertyOptional({ type: Object })
  operatingHours!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: Object })
  settings!: Record<string, unknown> | null;

  @ApiProperty({
    default: 0,
    description: '취소/거절을 제외한 매장 예약 수',
  })
  reservationCount!: number;

  @ApiProperty({
    type: Object,
    description:
      '매장 정보 번역(F-028). { en?: { businessName?, description?, address? }, ja?: …, zh?: … } — 없는 언어·필드는 한국어 원문을 쓴다',
    example: {
      en: {
        businessName: 'Butter Bakery',
        address: '123 Yanghwa-ro, Mapo-gu, Seoul',
      },
    },
  })
  translations!: Record<string, StoreTranslationTextDto>;
}

export class StoreTranslationTextDto {
  @ApiPropertyOptional()
  businessName?: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  address?: string;
}

export class CustomerStoreListResponseDto {
  @ApiProperty({ type: [CustomerStoreResponseDto] })
  items!: CustomerStoreResponseDto[];
}
