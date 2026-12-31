import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { authThrottlerModule } from '../auth/auth-throttler.config';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard';
import { GuestReservationMessagesController } from './guest-reservation-messages.controller';
import { ReservationMessageService } from './services/reservation-message.service';

describe('손님 예약 메시지 API', () => {
  let app: INestApplication;
  const messageService = {
    listForGuest: jest.fn().mockResolvedValue({ messages: [] }),
    sendFromGuest: jest.fn().mockResolvedValue({ id: 1 }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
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
      controllers: [GuestReservationMessagesController],
      providers: [
        AuthThrottlerGuard,
        { provide: ReservationMessageService, useValue: messageService },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    // main.ts와 같은 설정
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  afterEach(() => app.close());

  const url = '/api/guest/reservations/res_1/messages';
  const send = (token: string) =>
    request(app.getHttpServer())
      .post(`${url}?token=${token}`)
      .send({ text: 'hi' });

  it('after를 숫자로 넘기고, 없으면 비워 둔다', async () => {
    await request(app.getHttpServer()).get(`${url}?token=abc&after=12`);
    expect(messageService.listForGuest).toHaveBeenLastCalledWith(
      'res_1',
      'abc',
      12,
    );
    await request(app.getHttpServer()).get(`${url}?token=abc`).expect(200);
    expect(messageService.listForGuest).toHaveBeenLastCalledWith(
      'res_1',
      'abc',
      undefined,
    );
  });

  it.each([
    '',
    '?token=',
    '?token=a%20b',
    '?token=a&token=b&token=c%20',
    '?token=abc&after=-1',
    '?token=abc&after=x',
  ])('잘못된 쿼리(%s)는 400이다', async (query) => {
    await request(app.getHttpServer())
      .get(url + query)
      .expect(400);
    expect(messageService.listForGuest).not.toHaveBeenCalled();
  });

  it('보내기는 대화 하나에 10분 20건까지이고 다른 대화에는 영향이 없다', async () => {
    for (let i = 0; i < 20; i += 1) {
      await send('token-a').expect(201);
    }
    await send('token-a').expect(429);
    await send('token-b').expect(201);
  });
});
