import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { admin_messages_channel } from '@prisma/client';
import { SolapiMessageService } from 'solapi';
import { MailService } from '../../auth/services/mail.service';
import type { AdminMessageContact } from '../utils/admin-message.util';

export type AdminMessageSendResult = {
  /** 업체가 접수했으면 true. 손님이 받았다는 뜻은 아니다. */
  accepted: boolean;
  /** 실패 코드. 연락처가 섞일 수 있는 업체 오류 문장은 담지 않는다. */
  reason: string | null;
  providerMessageId: string | null;
};

const REQUIRED_ENV: Record<admin_messages_channel, string[]> = {
  sms: ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER_PHONE'],
  email: ['EMAIL_USER', 'EMAIL_PASSWORD'],
};

@Injectable()
export class AdminMessageSenderService {
  constructor(
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {}

  isConfigured(channel: admin_messages_channel): boolean {
    return REQUIRED_ENV[channel].every((key) =>
      Boolean(this.configService.get<string>(key)),
    );
  }

  async send(
    contact: AdminMessageContact,
    message: { subject: string; text: string },
  ): Promise<AdminMessageSendResult> {
    try {
      if (contact.channel === admin_messages_channel.email) {
        await this.mailService.sendMail({ to: contact.to, ...message });
        return { accepted: true, reason: null, providerMessageId: null };
      }
      const client = new SolapiMessageService(
        this.configService.getOrThrow<string>('SOLAPI_API_KEY'),
        this.configService.getOrThrow<string>('SOLAPI_API_SECRET'),
      );
      const result = await client.send({
        to: contact.to,
        from: this.configService.getOrThrow<string>('SOLAPI_SENDER_PHONE'),
        text: message.text,
        type: 'LMS',
      });
      return {
        accepted: true,
        reason: null,
        providerMessageId: result.groupInfo.groupId,
      };
    } catch (err: unknown) {
      return {
        accepted: false,
        reason: toErrorCode(err),
        providerMessageId: null,
      };
    }
  }
}

/** Solapi 접수 실패는 statusCode, 그 밖은 오류 코드·이름만 남긴다. */
function toErrorCode(err: unknown): string {
  const e = (err ?? {}) as {
    failedMessageList?: Array<{ statusCode?: string }>;
    errorCode?: unknown;
    code?: unknown;
    _tag?: unknown;
    name?: unknown;
  };
  const candidates = [
    e.failedMessageList?.[0]?.statusCode,
    e.errorCode,
    e.code,
    e._tag,
    e.name,
  ];
  const code = candidates.find(
    (value): value is string =>
      typeof value === 'string' && /^[\w.-]{1,60}$/.test(value),
  );
  return 'SEND_FAILED:' + (code ?? 'UNKNOWN');
}
