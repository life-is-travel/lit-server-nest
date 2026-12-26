import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';
import { StoreAuthGuard } from './guards/store-auth.guard';
import { CurrentStoreId } from './decorators/current-store.decorator';
import {
  OwnerSessionResponseDto,
  RefreshAccessTokenResponseDto,
} from './dto/auth-response.dto';
import { BusinessStatusQueryDto } from './dto/business-status.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { SendEmailVerificationDto } from './dto/send-email-verification.dto';
import { VerifyEmailCodeDto } from './dto/verify-email-code.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { AuthService } from './auth.service';

@ApiTags('Store Auth')
@UseGuards(AuthThrottlerGuard)
@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('email/send-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 1, ttl: 60_000 } })
  @ApiOperation({ summary: '매장 이메일 인증 코드를 발송합니다.' })
  @ApiOkResponse()
  sendEmailVerification(@Body() dto: SendEmailVerificationDto) {
    return this.authService.sendEmailVerification(dto);
  }

  // 비밀번호를 받는 곳이 아니라 기본 한도(15분 5회)를 쓰면 안 된다 — 번호를 한 번 틀리고
  // 재전송해 다시 넣으면 바로 15분 잠긴다. 대입 공격은 코드마다 5회 시도 제한(EMAIL_VERIFICATION_MAX_ATTEMPTS)과
  // 재발송 1분 1회가 막으므로, 여기는 연타만 막는다.
  @Post('email/verify-code')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: '매장 이메일 인증 코드를 검증합니다.' })
  @ApiOkResponse()
  verifyEmailCode(@Body() dto: VerifyEmailCodeDto) {
    return this.authService.verifyEmailCode(dto);
  }

  // 가입 화면에서 번호를 고쳐 가며 몇 번 누를 수 있어 로그인 한도보다 넉넉히, 대신 분당으로 묶는다.
  @Post('business/status')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      '사업자등록번호의 국세청 상태(계속·휴업·폐업·미등록)를 조회합니다.',
  })
  @ApiOkResponse()
  getBusinessStatus(@Body() dto: BusinessStatusQueryDto) {
    return this.authService.getBusinessStatus(dto.businessNumber);
  }

  @Post('register')
  @ApiOperation({ summary: '매장 계정을 생성합니다.' })
  @ApiCreatedResponse({ type: OwnerSessionResponseDto })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  // 성공한 로그인도 횟수에 들어가서 기본 한도(15분 5회)면 로그아웃·재로그인·계정 전환만으로 막힌다.
  // 비밀번호 대입은 5회 실패 시 10분 잠금(AuthService.login)이 막으므로 여기는 연타만 막는다.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '점주 계정으로 로그인합니다(최근 매장 토큰 + 매장 목록).',
  })
  @ApiOkResponse({ type: OwnerSessionResponseDto })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  // 로그인된 세션 유지용이라 로그인 한도(15분 5회)가 아니라 넉넉한 한도를 쓴다.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '매장 Refresh Token을 폐기합니다.' })
  @ApiOkResponse()
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto);
  }

  // 로그인된 세션 유지용이라 로그인 한도(15분 5회)가 아니라 넉넉한 한도를 쓴다.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '매장 Access Token을 재발급합니다.' })
  @ApiOkResponse({ type: RefreshAccessTokenResponseDto })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch('password')
  @UseGuards(StoreAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '매장 비밀번호를 변경합니다.' })
  @ApiOkResponse()
  changePassword(
    @CurrentStoreId() storeId: string,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(storeId, dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('withdraw')
  @UseGuards(StoreAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '점주 계정을 탈퇴하고 모든 매장을 폐점(개인정보 익명화)합니다.',
  })
  @ApiOkResponse()
  withdraw(@CurrentStoreId() storeId: string, @Body() dto: WithdrawDto) {
    return this.authService.withdraw(storeId, dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('store-closure')
  @UseGuards(StoreAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '지금 매장 하나만 폐점(익명화)하고 남은 최근 매장의 토큰을 발급합니다. 마지막 매장이면 409 LAST_STORE.',
  })
  @ApiOkResponse({ type: OwnerSessionResponseDto })
  closeStore(@CurrentStoreId() storeId: string, @Body() dto: WithdrawDto) {
    return this.authService.closeStore(storeId, dto);
  }
}
