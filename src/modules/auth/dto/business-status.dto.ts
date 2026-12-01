import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class BusinessStatusQueryDto {
  @ApiProperty({
    example: '1234567890',
    description: '하이픈 포함 가능, 숫자 10자리',
  })
  @IsString()
  businessNumber: string;
}
