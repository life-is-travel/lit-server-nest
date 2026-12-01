import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth.module';
import { FeedbacksModule } from '../feedbacks/feedbacks.module';
import { authThrottleTracker } from './auth-throttler.config';

/** imports 안에서 ThrottlerModule 설정(forRoot/forRootAsync)을 찾는다. */
function throttlerImports(module: object): unknown[] {
  const imports = (Reflect.getMetadata(MODULE_METADATA.IMPORTS, module) ??
    []) as unknown[];
  return imports.filter(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      (item as { module?: unknown }).module === ThrottlerModule,
  );
}

describe('auth throttler config', () => {
  // ThrottlerModule은 전역 모듈이라 설정이 두 곳에 있으면 나중 것이 앱 전체를 덮는다.
  // FeedbacksModule의 "30초 1회" 설정이 로그인·토큰 재발급까지 막던 원인.
  it('throttler 설정은 AuthModule 한 곳에만 있다', () => {
    expect(throttlerImports(AuthModule)).toHaveLength(1);
    expect(throttlerImports(FeedbacksModule)).toHaveLength(0);
  });

  describe('authThrottleTracker', () => {
    it('이메일이 있으면 이메일로 센다(계정별 로그인 시도 제한)', () => {
      expect(
        authThrottleTracker({
          body: { email: ' Owner@Example.com ' },
          headers: { 'x-forwarded-for': '1.1.1.1' },
          ip: '10.0.0.1',
        }),
      ).toBe('owner@example.com');
    });

    it('이메일이 없으면 프록시 뒤의 실제 손님 IP로 센다', () => {
      expect(
        authThrottleTracker({
          body: { refreshToken: 'x' },
          headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.2' },
          ip: '10.0.0.1',
        }),
      ).toBe('203.0.113.7');
    });

    it('x-forwarded-for가 배열이어도 첫 IP를 쓴다', () => {
      expect(
        authThrottleTracker({
          headers: { 'x-forwarded-for': ['198.51.100.4, 10.0.0.2'] },
          ip: '10.0.0.1',
        }),
      ).toBe('198.51.100.4');
    });

    it('프록시 헤더가 없으면 연결 IP를 쓴다', () => {
      expect(authThrottleTracker({ ip: '10.0.0.1' })).toBe('10.0.0.1');
      expect(authThrottleTracker({})).toBe('unknown');
    });
  });
});
