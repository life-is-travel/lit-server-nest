import { ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

const createMailService = (
  overrides: Record<string, string | number | boolean> = {},
) => {
  const sendMail = jest.fn().mockResolvedValue(undefined);
  const configService = {
    get: jest.fn((key: string) => {
      const values: Record<string, string | number | boolean> = {
        EMAIL_USER: 'contact@lifeistravel.io',
        EMAIL_PASSWORD: 'password',
        ...overrides,
      };

      return values[key];
    }),
    getOrThrow: jest.fn((key: string) => {
      const values: Record<string, string | number | boolean> = {
        EMAIL_HOST: 'smtp.example.com',
        EMAIL_PORT: 587,
        EMAIL_SECURE: false,
        EMAIL_FROM: 'Life is Travel <contact@lifeistravel.io>',
      };

      return values[key];
    }),
  };

  (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });

  return {
    service: new MailService(configService as never),
    sendMail,
  };
};

describe('MailService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('대화 버튼은 설정을 켰을 때만 예약 메일에 넣는다', async () => {
    const sentText = async (enabled: boolean) => {
      const { service, sendMail } = createMailService({
        RESERVATION_CHAT_LINK_ENABLED: enabled,
      });
      await service.sendReservationCreatedEmail('guest@example.com', {
        reservationId: 'res_123456',
        customerName: 'Guest',
        locale: 'en',
        storeName: 'Bin Mama Papa',
        startTime: new Date('2026-06-05T04:00:00.000Z'),
        endTime: new Date('2026-06-05T14:00:00.000Z'),
        bagCount: 1,
        totalAmount: 4500,
        chatToken: 'chat-token',
      });
      const [[mail]] = sendMail.mock.calls as [[{ text: string }]];
      return mail.text;
    };

    expect(await sentText(false)).not.toContain('chat-token');
    expect(await sentText(true)).toContain(
      'https://www.lifeistravel.io/en/reservations/res_123456/chat?token=chat-token',
    );
  });

  it('sends the reservation mail as HTML with a plain-text alternative', async () => {
    const { service, sendMail } = createMailService();

    await service.sendReservationCreatedEmail('guest@example.com', {
      reservationId: 'res_123456',
      customerName: 'Guest',
      locale: 'en',
      storeName: 'Bin Mama Papa',
      startTime: new Date('2026-06-05T04:00:00.000Z'),
      endTime: new Date('2026-06-05T14:00:00.000Z'),
      bagCount: 1,
      totalAmount: 4500,
    });

    const sent = (
      sendMail.mock.calls as Array<
        [
          {
            to: string;
            from: string;
            subject: string;
            text: string;
            html: string;
          },
        ]
      >
    )[0][0];
    expect(sent.to).toBe('guest@example.com');
    expect(sent.from).toBe('Life is Travel <contact@lifeistravel.io>');
    expect(sent.subject).toBe('[LIT] Reservation confirmed · Jun 5');
    expect(sent.text).toContain('123456');
    expect(sent.text).toContain('Bin Mama Papa');
    expect(sent.html).toContain('<table');
  });

  it('sends the same "how was it" review copy for owner checkout and auto-completed visits', async () => {
    const { service, sendMail } = createMailService();
    const base = {
      locale: 'en',
      storeName: 'Bin Mama Papa',
      customerName: 'Guest',
      reviewUrl: 'https://www.lifeistravel.io/en/review/res_1?token=t',
    };

    await service.sendReviewRequestEmail('guest@example.com', base);
    await service.sendReviewRequestEmail('guest@example.com', {
      ...base,
      variant: 'neutral',
    });

    const [confirmed, neutral] = (
      sendMail.mock.calls as Array<[{ subject: string; text: string }]>
    ).map(([m]) => m);
    expect(confirmed.text).toContain(
      'thanks for storing your luggage with LIT at Bin Mama Papa',
    );
    expect(neutral.subject).toBe(confirmed.subject);
    expect(neutral.text).not.toContain('confirmed');
    expect(neutral.text).toContain(base.reviewUrl);
  });

  it.each(['ko', 'en', 'ja', 'zh'])(
    'neutral review copy (%s) never claims the pickup was confirmed',
    async (locale) => {
      const { service, sendMail } = createMailService();
      await service.sendReviewRequestEmail('guest@example.com', {
        locale,
        storeName: 'S',
        customerName: 'N',
        reviewUrl: 'https://x/review',
        variant: 'neutral',
      });
      const text = (sendMail.mock.calls as Array<[{ text: string }]>)[0][0]
        .text;
      expect(text).not.toMatch(/찾아가신|pickup|お引き取り|取回/);
      expect(text).toContain('https://x/review');
    },
  );

  it('throws when SMTP credentials are missing', async () => {
    const configService = {
      get: jest.fn().mockReturnValue(''),
      getOrThrow: jest.fn(),
    };
    const service = new MailService(configService as never);

    await expect(
      service.sendReservationCreatedEmail('guest@example.com', {
        reservationId: 'res_123456',
        customerName: 'Guest',
        locale: 'en',
        startTime: new Date('2026-06-05T04:00:00.000Z'),
        bagCount: 1,
        totalAmount: 4500,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
