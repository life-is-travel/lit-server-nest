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
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentStore,
  CurrentStoreId,
} from '../auth/decorators/current-store.decorator';
import { StaffAllowed } from '../auth/decorators/staff-allowed.decorator';
import {
  type AuthenticatedStore,
  StoreAuthGuard,
} from '../auth/guards/store-auth.guard';
import {
  AwaitingThreadDto,
  ListMessagesQueryDto,
  MessageListResponseDto,
  MessageResponseDto,
  SendMessageDto,
} from './dto/reservation-message.dto';
import { ReservationMessageService } from './services/reservation-message.service';

/** F-031 매장 대화. 점주와 직원 모두 자기 매장 예약만 본다. */
@ApiTags('Store Reservation Messages')
@ApiBearerAuth()
@UseGuards(StoreAuthGuard)
@Controller('api/store')
export class StoreReservationMessagesController {
  constructor(private readonly messageService: ReservationMessageService) {}

  @Get('message-threads')
  @StaffAllowed()
  @ApiOperation({ summary: '매장의 답을 기다리는 열린 대화를 조회합니다.' })
  @ApiOkResponse({ type: [AwaitingThreadDto] })
  listAwaitingReply(@CurrentStoreId() storeId: string) {
    return this.messageService.listAwaitingReply(storeId);
  }

  @Get('reservations/:id/messages')
  @StaffAllowed()
  @ApiOperation({ summary: '예약 대화를 한국어로 조회합니다.' })
  @ApiOkResponse({ type: MessageListResponseDto })
  listMessages(
    @CurrentStoreId() storeId: string,
    @Param('id') id: string,
    @Query() query: ListMessagesQueryDto,
  ) {
    return this.messageService.listForStore(storeId, id, query.after);
  }

  @Post('reservations/:id/messages')
  @StaffAllowed()
  @ApiOperation({ summary: '매장이 손님에게 메시지를 보냅니다.' })
  @ApiCreatedResponse({ type: MessageResponseDto })
  sendMessage(
    @CurrentStore() actor: AuthenticatedStore,
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messageService.sendFromStore(actor, id, dto);
  }
}
