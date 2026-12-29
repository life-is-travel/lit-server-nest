import {
  type ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { createValidationException } from '../../common/pipes/validation-exception.factory';
import { AdminAuthGuard } from '../admin-auth/guards/admin-auth.guard';
import { AuthThrottlerGuard } from '../auth/guards/auth-throttler.guard';
import { AdminMessagesController } from './admin-messages.controller';
import { AdminMessageService } from './services/admin-message.service';

describe('AdminMessagesController', () => {
  const service = { send: jest.fn(), list: jest.fn() };
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminMessagesController],
      providers: [{ provide: AdminMessageService, useValue: service }],
    })
      .overrideGuard(AuthThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AdminAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest<{ adminId: string }>().adminId =
            'a1';
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
        exceptionFactory: createValidationException,
      }),
    );
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    jest.resetAllMocks();
    service.send.mockResolvedValue({});
    service.list.mockResolvedValue({});
  });

  const body = {
    requestId: '3f0f2c1e-7a55-4a0e-9a51-0b6f1f6f7c11',
    kind: 'custom',
    reservationIds: ['r1'],
    texts: { ko: '{name}님\n{store} {start}~{end}' },
  };
  const post = (data: object) =>
    request(app.getHttpServer()).post('/api/admin/messages').send(data);

  it('is protected by the throttler and admin JWT guard, in that order', () => {
    expect(Reflect.getMetadata('__guards__', AdminMessagesController)).toEqual([
      AuthThrottlerGuard,
      AdminAuthGuard,
    ]);
  });

  it('passes the signed-in admin and the body to the service with 200', async () => {
    await post(body).expect(200);
    expect(service.send).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining(body),
    );
  });

  it.each([
    ['unknown placeholder', { texts: { ko: '{phone}' } }],
    ['stray brace', { texts: { en: 'a { b' } }],
    ['text over 900 chars', { texts: { ko: 'x'.repeat(901) } }],
    ['unknown language', { texts: { fr: 'x' } }],
    ['missing texts', { texts: undefined }],
    ['requestId not a uuid', { requestId: 'x' }],
    ['unknown kind', { kind: 'ad' }],
    ['no reservations', { reservationIds: [] }],
    ['duplicate reservations', { reservationIds: ['r1', 'r1'] }],
    [
      'over 100 reservations',
      { reservationIds: Array.from({ length: 101 }, (_, i) => 'r' + i) },
    ],
    ['a phone number in the request', { phone: '01012345678' }],
  ])('rejects %s', async (_name, over) => {
    await post({ ...body, ...over }).expect(400);
    expect(service.send).not.toHaveBeenCalled();
  });

  it('applies list defaults', async () => {
    await request(app.getHttpServer()).get('/api/admin/messages').expect(200);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 20 }),
    );
  });
});
