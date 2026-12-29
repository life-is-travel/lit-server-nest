import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  admin_messages_channel,
  admin_messages_kind,
  admin_messages_status,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  emptyToUndefined,
  optionalNumber,
} from '../../../common/transformers/legacy-input.transformer';

export const ADMIN_MESSAGE_MAX_RESERVATIONS = 100;
/** LMS 본문 한도(2,000바이트, 한글 2바이트) 안에서 치환값이 들어갈 자리를 남긴다. */
export const ADMIN_MESSAGE_MAX_TEXT_LENGTH = 900;

const TEXT_PATTERN = /^(?:[^{}]|\{(?:name|store|start|end)\})*$/;
const TEXT_PATTERN_MESSAGE =
  '중괄호는 {name}, {store}, {start}, {end}만 쓸 수 있습니다.';

export class AdminMessageTextsDto {
  @ApiPropertyOptional({
    example: '[LIT] {name}님, {store} 예약이 취소되었습니다.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_MESSAGE_MAX_TEXT_LENGTH)
  @Matches(TEXT_PATTERN, { message: TEXT_PATTERN_MESSAGE })
  ko?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_MESSAGE_MAX_TEXT_LENGTH)
  @Matches(TEXT_PATTERN, { message: TEXT_PATTERN_MESSAGE })
  en?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_MESSAGE_MAX_TEXT_LENGTH)
  @Matches(TEXT_PATTERN, { message: TEXT_PATTERN_MESSAGE })
  ja?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_MESSAGE_MAX_TEXT_LENGTH)
  @Matches(TEXT_PATTERN, { message: TEXT_PATTERN_MESSAGE })
  zh?: string;
}

export class SendAdminMessagesDto {
  @ApiProperty({
    format: 'uuid',
    description: '클라이언트가 만든 요청 번호. 같은 값이면 다시 보내지 않는다.',
  })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ enum: admin_messages_kind })
  @IsEnum(admin_messages_kind)
  kind!: admin_messages_kind;

  @ApiProperty({ type: [String], maxItems: ADMIN_MESSAGE_MAX_RESERVATIONS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ADMIN_MESSAGE_MAX_RESERVATIONS)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(255, { each: true })
  reservationIds!: string[];

  @ApiProperty({ type: AdminMessageTextsDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => AdminMessageTextsDto)
  texts!: AdminMessageTextsDto;

  @ApiPropertyOptional({
    default: false,
    description: 'true면 보내지도 저장하지도 않고 결과만 미리 본다.',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class AdminMessageListQueryDto {
  @ApiPropertyOptional({ description: '이 예약(같은 그룹 포함)의 기록만' })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(255)
  reservationId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

/** ready는 dryRun에서만 나온다(저장되는 상태가 아님). */
export const ADMIN_MESSAGE_ITEM_STATUSES = [
  'ready',
  ...Object.values(admin_messages_status),
] as const;
export type AdminMessageItemStatus =
  (typeof ADMIN_MESSAGE_ITEM_STATUSES)[number];

export class AdminMessageItemDto {
  @ApiProperty({ description: '그룹 예약이면 그룹 번호(대표 예약 번호)' })
  reservationId!: string;

  @ApiProperty({ enum: ['ko', 'en', 'ja', 'zh'] })
  locale!: string;

  @ApiProperty({ enum: admin_messages_channel, nullable: true })
  channel!: admin_messages_channel | null;

  @ApiProperty({ type: String, nullable: true })
  text!: string | null;

  @ApiProperty({ enum: ADMIN_MESSAGE_ITEM_STATUSES })
  status!: AdminMessageItemStatus;

  @ApiProperty({ type: String, nullable: true, example: 'NO_CONTACT' })
  reason!: string | null;
}

export class AdminMessageSummaryDto {
  @ApiProperty() ready!: number;
  @ApiProperty() pending!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() skipped!: number;
}

export class SendAdminMessagesResponseDto {
  @ApiProperty() requestId!: string;
  @ApiProperty() dryRun!: boolean;
  @ApiProperty({ type: AdminMessageSummaryDto })
  summary!: AdminMessageSummaryDto;
  @ApiProperty({ type: [AdminMessageItemDto] })
  items!: AdminMessageItemDto[];
}

export class AdminMessageLogDto extends AdminMessageItemDto {
  @ApiProperty() id!: string;
  @ApiProperty() requestId!: string;
  @ApiProperty() adminId!: string;
  @ApiProperty({ enum: admin_messages_kind }) kind!: admin_messages_kind;
  @ApiProperty() createdAt!: Date;
}

export class AdminMessageListResponseDto {
  @ApiProperty({ type: [AdminMessageLogDto] }) items!: AdminMessageLogDto[];
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
}
