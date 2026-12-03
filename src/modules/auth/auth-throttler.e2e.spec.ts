import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { authThrottlerModule } from './auth-throttler.config';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';
import { StoreAuthGuard } from './guards/store-auth.guard';

describe('AuthController 요청 횟수 제한', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({ AUTH_RATE_LIMIT_TTL: 900_000, AUTH_RATE_LIMIT_LIMIT: 5 }),
          ],
        }),
        authThrottlerModule,
      ],
      controllers: [AuthController],
      providers: [
        AuthThrottlerGuard,
        {
          provide: AuthService,
          useValue: {
            refresh: jest.fn().mockResolvedValue({ token: 'access' }),
            login: jest.fn().mockResolvedValue({ token: 'access' }),
            verifyEmailCode: jest.fn().mockResolvedValue({ verified: true }),
          },
        },
      ],
    })
      .overrideGuard(StoreAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('토큰 재발급은 같은 IP에서 연달아 불러도 막히지 않는다', async () => {
    for (let i = 0; i < 6; i += 1) {
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('x-forwarded-for', '203.0.113.7')
        .send({ refreshToken: 'r' })
        .expect(200);
    }
  });

  it('로그인은 같은 이메일로 15분에 5번까지만 받는다', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'x' })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'x' })
      .expect(429);
  });

  it('이메일 인증번호 확인은 로그인 한도(15분 5회)에 묶이지 않고 분당 10번까지 받는다', async () => {
    const verify = () =>
      request(app.getHttpServer())
        .post('/api/auth/email/verify-code')
        .send({ email: 'owner@example.com', code: '123456' });

    for (let i = 0; i < 10; i += 1) {
      await verify().expect(200);
    }
    await verify().expect(429);
  });

  it('IP가 다른 손님끼리는 한도를 같이 쓰지 않는다', async () => {
    const refreshFrom = (ip: string) =>
      request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('x-forwarded-for', ip)
        .send({ refreshToken: 'r' });

    for (let i = 0; i < 30; i += 1) {
      await refreshFrom('203.0.113.7').expect(200);
    }
    await refreshFrom('203.0.113.7').expect(429);
    await refreshFrom('198.51.100.4').expect(200);
  });
});
