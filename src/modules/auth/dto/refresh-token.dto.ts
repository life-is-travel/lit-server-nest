import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @ApiProperty({ example: 'refresh.jwt.token' })
  @IsString()
  @MinLength(1)
  refreshToken: string;

  /**
   * true면 refresh 토큰도 새로 발급해 유효기간을 다시 시작한다(쓰는 동안 로그인 유지).
   * 새 토큰을 저장하는 앱만 보낸다. 안 보내면 예전처럼 access 토큰만 준다.
   */
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  rotate?: boolean;
}
