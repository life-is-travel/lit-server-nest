import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import {
  buildReservationCreatedMail,
  type ReservationCreatedMailContext,
} from './reservation-created-mail';
import {
  buildReservationReplyMail,
  type ReservationReplyMailParams,
} from './reservation-reply-mail';
import {
  buildReviewRequestMail,
  type ReviewRequestMailParams,
} from './review-request-mail';

export type { ReservationCreatedMailContext } from './reservation-created-mail';

type SendMailOptions = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

@Injectable()
export class MailService {
  constructor(private readonly configService: ConfigService) {}

  async sendReviewRequestEmail(
    to: string,
    params: ReviewRequestMailParams,
  ): Promise<void> {
    await this.sendMail({ to, ...buildReviewRequestMail(params) });
  }

  async sendVerificationEmail(email: string, code: string): Promise<void> {
    await this.sendMail({
      to: email,
      subject: '[Lit] 이메일 인증 코드',
      text: `[Lit] 이메일 인증 코드

인증 코드: ${code}

이 코드는 3분 내에만 유효합니다.

- Lit`,
    });
  }

  async sendReservationCreatedEmail(
    email: string,
    context: ReservationCreatedMailContext,
  ): Promise<void> {
    // 랜딩 대화 화면이 배포되기 전에는 메일에 대화 버튼을 넣지 않는다(F-031).
    const chatLinkEnabled = this.configService.get<boolean>(
      'RESERVATION_CHAT_LINK_ENABLED',
      false,
    );
    const mail = buildReservationCreatedMail(email, {
      ...context,
      chatToken: chatLinkEnabled ? context.chatToken : null,
    });
    await this.sendMail({ to: email, ...mail });
  }

  async sendReservationReplyEmail(
    to: string,
    params: ReservationReplyMailParams,
  ): Promise<void> {
    await this.sendMail({ to, ...buildReservationReplyMail(params) });
  }

  async sendMail(options: SendMailOptions): Promise<void> {
    const user = this.configService.get<string>('EMAIL_USER');
    const pass = this.configService.get<string>('EMAIL_PASSWORD');

    if (!user || !pass) {
      throw new ServiceUnavailableException({
        code: 'EMAIL_CONFIG_MISSING',
        message: '이메일 발송 설정이 누락되었습니다.',
      });
    }

    const transporter = nodemailer.createTransport({
      host: this.configService.getOrThrow<string>('EMAIL_HOST'),
      port: this.configService.getOrThrow<number>('EMAIL_PORT'),
      secure: this.configService.getOrThrow<boolean>('EMAIL_SECURE'),
      auth: { user, pass },
    });

    await transporter.sendMail({
      from: this.configService.getOrThrow<string>('EMAIL_FROM'),
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
  }
}
