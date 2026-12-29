import { ConfigService } from '@nestjs/config';
import { MailService } from '../../auth/services/mail.service';
import { AdminMessageSenderService } from './admin-message-sender.service';

const mockSend = jest.fn();
jest.mock('solapi', () => ({
  SolapiMessageService: jest.fn(() => ({ send: mockSend })),
}));

const ENV: Record<string, string> = {
  SOLAPI_API_KEY: 'k',
  SOLAPI_API_SECRET: 's',
  SOLAPI_SENDER_PHONE: '0200000000',
  EMAIL_USER: 'u',
};

describe('AdminMessageSenderService', () => {
  const sendMail = jest.fn();
  const config = {
    get: (key: string) => ENV[key],
    getOrThrow: (key: string) => ENV[key],
  } as unknown as ConfigService;
  const service = new AdminMessageSenderService(config, {
    sendMail,
  } as unknown as MailService);
  const message = { subject: '제목', text: '본문' };

  beforeEach(() => jest.resetAllMocks());

  it('reports whether every env var of a channel is set', () => {
    expect(service.isConfigured('sms')).toBe(true);
    expect(service.isConfigured('email')).toBe(false);
  });

  it('sends sms as LMS and keeps the provider group id', async () => {
    const { SolapiMessageService } =
      jest.requireMock<typeof import('solapi')>('solapi');
    (SolapiMessageService as unknown as jest.Mock).mockImplementation(() => ({
      send: mockSend,
    }));
    mockSend.mockResolvedValue({ groupInfo: { groupId: 'G1' } });

    await expect(
      service.send({ channel: 'sms', to: '01012345678' }, message),
    ).resolves.toEqual({
      accepted: true,
      reason: null,
      providerMessageId: 'G1',
    });
    expect(mockSend).toHaveBeenCalledWith({
      to: '01012345678',
      from: '0200000000',
      text: '본문',
      type: 'LMS',
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends email with the subject', async () => {
    await expect(
      service.send({ channel: 'email', to: 'a@b.co' }, message),
    ).resolves.toMatchObject({ accepted: true });
    expect(sendMail).toHaveBeenCalledWith({ to: 'a@b.co', ...message });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns only an error code, never the provider message with the address', async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error('rejected a@b.co'), { code: 'EENVELOPE' }),
    );
    await expect(
      service.send({ channel: 'email', to: 'a@b.co' }, message),
    ).resolves.toEqual({
      accepted: false,
      reason: 'SEND_FAILED:EENVELOPE',
      providerMessageId: null,
    });
  });
});
