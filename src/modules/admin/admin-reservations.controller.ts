import { Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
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
import { AdminCancelReservationResponseDto } from './dto/admin-reservation.dto';
import { AdminReservationCancelService } from './services/admin-reservation-cancel.service';

/** F-030 관리자 예약 취소. */
@ApiTags('Admin Reservations')
@ApiBearerAuth()
@UseGuards(AuthThrottlerGuard, AdminAuthGuard)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@Controller('api/admin/reservations')
export class AdminReservationsController {
  constructor(private readonly cancelService: AdminReservationCancelService) {}

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: '짐을 맡기기 전 예약을 취소(묶음 전체).' })
  @ApiOkResponse({ type: AdminCancelReservationResponseDto })
  cancel(@CurrentAdminId() adminId: string, @Param('id') id: string) {
    return this.cancelService.cancel(adminId, id);
  }
}
