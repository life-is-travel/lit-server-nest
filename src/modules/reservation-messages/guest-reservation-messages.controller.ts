import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard';
import {
  GuestChatTokenQueryDto,
  GuestListMessagesQueryDto,
  MessageListResponseDto,
  MessageResponseDto,
  SendMessageDto,
} from './dto/reservation-message.dto';
import { ReservationMessageService } from './services/reservation-message.service';

/** F-031 손님 대화. 예약마다 만든 chatToken으로만 열린다. */
@ApiTags('Guest Reservation Messages')
@UseGuards(AuthThrottlerGuard)
@Controller('api/guest/reservations/:id/messages')
export class GuestReservationMessagesController {
  constructor(private readonly messageService: ReservationMessageService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: '예약 대화를 손님 언어로 조회합니다.' })
  @ApiOkResponse({ type: MessageListResponseDto })
  list(@Param('id') id: string, @Query() query: GuestListMessagesQueryDto) {
    return this.messageService.listForGuest(id, query.token, query.after);
  }

  @Post()
  @Throttle({
    default: {
      limit: 20,
      ttl: 10 * 60_000,
      // 같은 와이파이를 쓰는 손님끼리 한도를 나눠 쓰지 않도록 IP가 아니라 대화별로 센다.
      getTracker: (request: { query: { token?: unknown } }) =>
        String(request.query.token),
    },
  })
  @ApiOperation({ summary: '손님이 매장에 메시지를 보냅니다.' })
  @ApiCreatedResponse({ type: MessageResponseDto })
  send(
    @Param('id') id: string,
    @Query() { token }: GuestChatTokenQueryDto,
    @Body() dto: SendMessageDto,
  ) {
    return this.messageService.sendFromGuest(id, token, dto);
  }
}
