import { ApiProperty } from '@nestjs/swagger';

export class AdminCancelReservationResponseDto {
  @ApiProperty({ description: '대표 예약 번호' })
  id!: string;

  @ApiProperty({ description: '묶음 번호. 묶음이 아니면 예약 번호' })
  groupId!: string;

  @ApiProperty({ enum: ['cancelled'] })
  status!: 'cancelled';

  @ApiProperty({
    description: '이번에 취소한 행 수. 이미 취소된 예약이면 0',
  })
  cancelledCount!: number;
}
