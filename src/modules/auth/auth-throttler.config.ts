import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

type ThrottledRequest = {
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  ip?: unknown;
};

/**
 * 요청 횟수를 셀 키.
 * - 이메일이 있으면(로그인·가입·인증) 계정별로 센다. 비밀번호 대입을 막는 목적.
 * - 없으면 실제 손님 IP. 서버가 프록시(Render) 뒤에 있어 request.ip는 프록시 주소라,
 *   그대로 쓰면 모든 사용자가 한 칸을 같이 쓰게 된다. 그래서 x-forwarded-for 첫 IP를 쓴다.
 */
export function authThrottleTracker(request: ThrottledRequest): string {
  const body = request.body as { email?: unknown } | undefined;
  if (typeof body?.email === 'string' && body.email.trim().length > 0) {
    return body.email.trim().toLowerCase();
  }

  const forwardedFor = request.headers?.['x-forwarded-for'];
  const first = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
  const forwardedIp = first?.split(',')[0]?.trim();
  if (forwardedIp) return forwardedIp;

  return typeof request.ip === 'string' ? request.ip : 'unknown';
}

/**
 * 앱 전체의 요청 횟수 제한 설정. ThrottlerModule은 전역 모듈이라 이 한 곳에서만 등록한다.
 * 기본값(AUTH_RATE_LIMIT_*, 기본 15분 5회)은 로그인처럼 비밀번호를 받는 곳에 쓰고,
 * 그 밖의 엔드포인트는 각자 @Throttle로 한도를 정한다.
 */
export const authThrottlerModule = ThrottlerModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (configService: ConfigService) => [
    {
      ttl: configService.getOrThrow<number>('AUTH_RATE_LIMIT_TTL'),
      limit: configService.getOrThrow<number>('AUTH_RATE_LIMIT_LIMIT'),
      getTracker: (request: Record<string, unknown>) =>
        authThrottleTracker(request),
    },
  ],
});
