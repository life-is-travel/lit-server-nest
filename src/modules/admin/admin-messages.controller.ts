import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentAdminId } from '../admin-auth/decorators/current-admin.decorator';
import { AdminAuthGuard } from '../admin-auth/guards/admin-auth.guard';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard';
import {
  AdminMessageListQueryDto,
  AdminMessageListResponseDto,
  SendAdminMessagesDto,
  SendAdminMessagesResponseDto,
} from './dto/admin-message.dto';
import { AdminMessageService } from './services/admin-message.service';

/** F-029 관리자 예약 안내 메시지. 광고 문자는 보내지 않는다. */
@ApiTags('Admin Messages')
@ApiBearerAuth()
@UseGuards(AuthThrottlerGuard, AdminAuthGuard)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller('api/admin/messages')
export class AdminMessagesController {
  constructor(private readonly messageService: AdminMessageService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: '예약 손님에게 안내 메시지 발송(dryRun=미리보기).' })
  @ApiOkResponse({ type: SendAdminMessagesResponseDto })
  send(@CurrentAdminId() adminId: string, @Body() dto: SendAdminMessagesDto) {
    return this.messageService.send(adminId, dto);
  }

  @Get()
  @ApiOperation({ summary: '관리자 메시지 발송 기록(최신순).' })
  @ApiOkResponse({ type: AdminMessageListResponseDto })
  list(@Query() query: AdminMessageListQueryDto) {
    return this.messageService.list(query);
  }
}
