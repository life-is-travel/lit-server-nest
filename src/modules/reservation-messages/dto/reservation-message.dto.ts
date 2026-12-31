import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
} from '@nestjs/swagger';
import { reservation_messages_sender } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { optionalNumber } from '../../../common/transformers/legacy-input.transformer';

export class ListMessagesQueryDto {
  @ApiPropertyOptional({
    description: '이 id 다음 메시지만 조회합니다. 없으면 최근 50개입니다.',
  })
  @IsOptional()
  @Transform(optionalNumber)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  after?: number;
}

export class GuestChatTokenQueryDto {
  @ApiProperty({ description: '예약 생성 응답의 chatToken입니다.' })
  @IsString()
  @Matches(/^[\w-]{1,64}$/)
  token!: string;
}

export class GuestListMessagesQueryDto extends IntersectionType(
  GuestChatTokenQueryDto,
  ListMessagesQueryDto,
) {}

export class SendMessageDto {
  @ApiPropertyOptional({
    description: '1~1,000자. quickCode와 둘 중 하나만 보냅니다.',
  })
  @IsOptional()
  @IsString()
  text?: string;

  @ApiPropertyOptional({ description: '빠른 답장 코드입니다.', example: 'ok' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  quickCode?: string;
}

export class MessageResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ enum: reservation_messages_sender })
  sender!: reservation_messages_sender;

  @ApiProperty({ enum: ['text', 'quick'] })
  kind!: 'text' | 'quick';

  @ApiProperty({ description: '보는 사람 언어로 된 본문입니다.' })
  text!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '번역해서 보여준 메시지의 원문입니다.',
  })
  original!: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: '매장 조회 전용: 매장이 보낸 메시지가 손님에게 보인 번역문.',
  })
  translated?: string | null;

  @ApiProperty({ description: '번역하지 못해 원문을 전달했습니다.' })
  translateFailed!: boolean;

  @ApiProperty()
  createdAt!: Date;
}

export class ThreadStateDto {
  @ApiProperty({ description: 'false면 읽기만 됩니다.' })
  open!: boolean;

  @ApiProperty({ type: Date, nullable: true })
  closesAt!: Date | null;

  @ApiPropertyOptional({ description: 'after 없이 조회할 때만 있습니다.' })
  storeOpenNow?: boolean;

  @ApiPropertyOptional({ type: Date, nullable: true })
  nextOpenAt?: Date | null;
}

export class QuickReplyDto {
  @ApiProperty()
  code!: string;

  @ApiPropertyOptional({ description: '매장 앱 버튼 이름입니다.' })
  label?: string;

  @ApiProperty({ description: '보내는 사람 언어의 문장입니다.' })
  text!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: '매장 조회 전용: 손님에게 보일 문장. 한국어 손님이면 null.',
  })
  translated?: string | null;
}

export class MessageStoreDto {
  @ApiProperty()
  name!: string;
}

export class MessageCustomerDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ example: 'ja' })
  locale!: string;
}

/** store·customer·quickReplies는 after 없이 조회할 때만 있다(폴링 응답을 가볍게). */
export class MessageListResponseDto {
  @ApiProperty({ type: ThreadStateDto })
  thread!: ThreadStateDto;

  @ApiProperty({ type: [MessageResponseDto] })
  messages!: MessageResponseDto[];

  @ApiPropertyOptional({ type: MessageStoreDto })
  store?: MessageStoreDto;

  @ApiPropertyOptional({
    type: MessageCustomerDto,
    description: '매장 조회 전용입니다.',
  })
  customer?: MessageCustomerDto;

  @ApiPropertyOptional({ type: [QuickReplyDto] })
  quickReplies?: QuickReplyDto[];
}

export class AwaitingThreadDto {
  @ApiProperty({ description: '대표 예약 id(그룹 번호)입니다.' })
  reservationId!: string;

  @ApiProperty()
  customerName!: string;

  @ApiProperty({ example: 'ja' })
  customerLocale!: string;

  @ApiProperty()
  startTime!: Date;

  @ApiProperty({ description: '한국어 본문(번역 실패면 원문)입니다.' })
  lastMessage!: string;

  @ApiProperty()
  lastMessageAt!: Date;
}
