import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  reservation_messages,
  reservation_messages_sender,
  reservation_messages_translate_status,
} from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import type { AuthenticatedStore } from '../../auth/guards/store-auth.guard';
import { localizedStoreName } from '../../auth/services/reservation-created-mail';
import {
  normalizeReservationLocale,
  ReservationLocale,
} from '../../reservations/reservation.constants';
import {
  AwaitingThreadDto,
  MessageListResponseDto,
  MessageResponseDto,
  SendMessageDto,
} from '../dto/reservation-message.dto';
import {
  recipientLocale,
  toCustomerQuickReplies,
  toMessageResponse,
  toStoreQuickReplies,
} from '../mappers/reservation-message.mapper';
import {
  CUSTOMER_QUICK_REPLIES,
  fillQuickReply,
  STORE_QUICK_REPLIES,
} from '../quick-replies';
import {
  TRANSLATION_PROVIDER,
  type TranslationProvider,
} from '../translation/translation-provider';
import { getThreadState, ThreadState } from '../utils/thread-policy.util';
import {
  MessageStoreInfo,
  MessageStoreInfoService,
} from './message-store-info.service';
import { ReservationMessageNotifier } from './reservation-message-notifier.service';

export const MAX_MESSAGE_LENGTH = 1_000;
const PAGE_SIZE = 50;
/** 매장 답장을 이 시간 동안 모아 메일 한 통으로 보낸다. */
const REPLY_MAIL_DELAY_MS = 3 * 60 * 1000;

const THREAD_RESERVATION_SELECT = {
  id: true,
  store_id: true,
  reservation_group_id: true,
  chat_token: true,
  customer_name: true,
  customer_email: true,
  locale: true,
  status: true,
  start_time: true,
  end_time: true,
  actual_end_time: true,
  updated_at: true,
} satisfies Prisma.reservationsSelect;

type ThreadReservationRow = Prisma.reservationsGetPayload<{
  select: typeof THREAD_RESERVATION_SELECT;
}>;

type Conversation = {
  /** 대화방 번호 = 그룹 번호(대표 예약 id) */
  id: string;
  storeId: string;
  customerName: string;
  customerEmail: string | null;
  customerLocale: ReservationLocale;
  startTime: Date;
  state: ThreadState;
};

type Sender = { type: reservation_messages_sender; staffId: string | null };

type MessageContent = Pick<
  reservation_messages,
  'body' | 'translated_body' | 'translate_status' | 'quick_code'
>;

/** 손님 ↔ 매장 예약 메시지(F-031). 알림은 ReservationMessageNotifier가 맡는다. */
@Injectable()
export class ReservationMessageService {
  private readonly logger = new Logger(ReservationMessageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeInfo: MessageStoreInfoService,
    private readonly notifier: ReservationMessageNotifier,
    @Inject(TRANSLATION_PROVIDER)
    private readonly translator: TranslationProvider,
  ) {}

  async listForGuest(
    reservationId: string,
    token: string,
    after?: number,
  ): Promise<MessageListResponseDto> {
    const conversation = await this.findByToken(reservationId, token);
    const response = await this.list(conversation, 'customer', after);
    await this.markSeenByCustomer(conversation.id, response.messages);
    return response;
  }

  async sendFromGuest(
    reservationId: string,
    token: string,
    dto: SendMessageDto,
  ): Promise<MessageResponseDto> {
    const conversation = await this.findByToken(reservationId, token);
    return this.send(conversation, { type: 'customer', staffId: null }, dto);
  }

  async listForStore(
    storeId: string,
    reservationId: string,
    after?: number,
  ): Promise<MessageListResponseDto> {
    const conversation = await this.findByStore(storeId, reservationId);
    return this.list(conversation, 'store', after);
  }

  async sendFromStore(
    actor: AuthenticatedStore,
    reservationId: string,
    dto: SendMessageDto,
  ): Promise<MessageResponseDto> {
    const conversation = await this.findByStore(actor.storeId, reservationId);
    const staffId = actor.role === 'staff' ? (actor.staffId ?? null) : null;
    return this.send(conversation, { type: 'store', staffId }, dto);
  }

  /** 매장이 답해야 하는 열린 대화. 최근 메시지 순 */
  async listAwaitingReply(storeId: string): Promise<AwaitingThreadDto[]> {
    const threads = await this.prisma.reservation_threads.findMany({
      where: { store_id: storeId, last_sender: 'customer' },
      orderBy: { last_message_at: 'desc' },
      take: PAGE_SIZE,
      select: { reservation_id: true },
    });
    if (threads.length === 0) {
      return [];
    }

    const ids = threads.map((thread) => thread.reservation_id);
    const [rows, lastMessages] = await Promise.all([
      this.prisma.reservations.findMany({
        where: { reservation_group_id: { in: ids } },
        select: THREAD_RESERVATION_SELECT,
      }),
      this.findLastMessages(ids),
    ]);

    return ids.flatMap((id) => {
      const group = rows.filter((row) => row.reservation_group_id === id);
      const lastMessage = lastMessages.get(id);
      if (group.length === 0 || !lastMessage) {
        return [];
      }
      const conversation = toConversation(group);
      if (!conversation.state.open) {
        return [];
      }
      return [
        {
          reservationId: id,
          customerName: conversation.customerName,
          customerLocale: conversation.customerLocale,
          startTime: conversation.startTime,
          lastMessage: lastMessage.translated_body ?? lastMessage.body,
          lastMessageAt: lastMessage.created_at,
        },
      ];
    });
  }

  private async list(
    conversation: Conversation,
    viewer: reservation_messages_sender,
    after?: number,
  ): Promise<MessageListResponseDto> {
    const isPolling = after !== undefined;
    // 폴링(10초마다)에서는 매장 정보를 다시 읽지 않는다.
    const [messages, stores] = await Promise.all([
      this.findMessages(conversation.id, after),
      isPolling ? null : this.storeInfo.load([conversation.storeId]),
    ]);
    const base = {
      thread: conversation.state,
      messages: messages.map((message) => toMessageResponse(message, viewer)),
    };
    const store = stores?.get(conversation.storeId);
    if (!store) {
      return base;
    }

    const { name, nameTranslations, openState } = store;
    const { customerLocale, customerName, state } = conversation;
    const thread = {
      ...state,
      storeOpenNow: openState.isOpen,
      nextOpenAt: openState.nextOpenAt,
    };
    if (viewer === 'customer') {
      return {
        ...base,
        thread,
        store: {
          name: localizedStoreName(name, nameTranslations, customerLocale),
        },
        quickReplies: state.open ? toCustomerQuickReplies(customerLocale) : [],
      };
    }
    return {
      ...base,
      thread,
      store: { name },
      customer: { name: customerName, locale: customerLocale },
      quickReplies: state.open
        ? toStoreQuickReplies(customerLocale, openState.closesToday)
        : [],
    };
  }

  private async findMessages(
    conversationId: string,
    after?: number,
  ): Promise<reservation_messages[]> {
    if (after !== undefined) {
      return this.prisma.reservation_messages.findMany({
        where: { reservation_id: conversationId, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: PAGE_SIZE,
      });
    }
    const latest = await this.prisma.reservation_messages.findMany({
      where: { reservation_id: conversationId },
      orderBy: { id: 'desc' },
      take: PAGE_SIZE,
    });
    return latest.reverse();
  }

  private async findLastMessages(
    conversationIds: string[],
  ): Promise<Map<string, reservation_messages>> {
    const lastIds = await this.prisma.reservation_messages.groupBy({
      by: ['reservation_id'],
      where: { reservation_id: { in: conversationIds } },
      _max: { id: true },
    });
    const messages = await this.prisma.reservation_messages.findMany({
      where: { id: { in: lastIds.flatMap(({ _max }) => _max.id ?? []) } },
    });
    return new Map(
      messages.map((message) => [message.reservation_id, message]),
    );
  }

  /** 새로 본 매장 메시지가 있을 때만 쓴다. 대기 중인 메일은 cron이 이 값을 보고 건너뛴다. */
  private async markSeenByCustomer(
    conversationId: string,
    messages: MessageResponseDto[],
  ): Promise<void> {
    const lastStoreMessage = messages.findLast(
      ({ sender }) => sender === 'store',
    );
    if (!lastStoreMessage) {
      return;
    }
    await this.prisma.reservation_threads.updateMany({
      where: {
        reservation_id: conversationId,
        customer_notified_message_id: { lt: lastStoreMessage.id },
      },
      data: { customer_notified_message_id: lastStoreMessage.id },
    });
  }

  private async send(
    conversation: Conversation,
    sender: Sender,
    dto: SendMessageDto,
  ): Promise<MessageResponseDto> {
    if (!conversation.state.open) {
      throw new ConflictException({
        code: 'THREAD_CLOSED',
        message: '대화가 끝난 예약입니다.',
      });
    }
    const text = readText(dto);

    const stores = await this.storeInfo.load([conversation.storeId]);
    const store = stores.get(conversation.storeId);
    // 번역(외부 API)은 최대 3초 걸리므로 DB 트랜잭션 밖에서 먼저 끝낸다.
    const content = dto.quickCode
      ? quickReplyContent(dto.quickCode, sender.type, conversation, store)
      : await this.translateContent(text, sender.type, conversation);

    const isFromCustomer = sender.type === 'customer';
    const holdPush = isFromCustomer && store?.openState.isOpen === false;
    const message = await this.save(conversation, sender, content, holdPush);

    if (isFromCustomer && !holdPush) {
      this.notifier.pushCustomerMessage({
        storeId: conversation.storeId,
        storeName: store?.name ?? '',
        reservationId: conversation.id,
        customerName: conversation.customerName,
        text: content.translated_body ?? content.body,
      });
    }
    return toMessageResponse(message, sender.type);
  }

  private async save(
    conversation: Conversation,
    sender: Sender,
    content: MessageContent,
    holdPush: boolean,
  ): Promise<reservation_messages> {
    const now = new Date();
    const where = { reservation_id: conversation.id };
    const lastMessage = { last_sender: sender.type, last_message_at: now };

    // 첫 메시지면 대화방을 만든다. 동시에 와도 INSERT IGNORE라 하나만 생긴다.
    await this.prisma.reservation_threads.createMany({
      data: [
        {
          ...where,
          ...lastMessage,
          store_id: conversation.storeId,
          created_at: now,
        },
      ],
      skipDuplicates: true,
    });

    // 대화방 행을 먼저 잠가 같은 대화의 메시지를 줄 세운다. 그래야 id 순서와 저장 순서가 같아
    // after로 조회할 때 빠지는 메시지가 없고, 동시에 보내도 교착이 생기지 않는다.
    const [, message] = await this.prisma.$transaction([
      this.prisma.reservation_threads.updateMany({
        where,
        data: {
          ...lastMessage,
          ...(sender.type === 'store' ? { store_push_pending: false } : {}),
          ...(holdPush ? { store_push_pending: true } : {}),
        },
      }),
      this.prisma.reservation_messages.create({
        data: {
          ...where,
          ...content,
          sender: sender.type,
          sender_staff_id: sender.staffId,
          created_at: now,
        },
      }),
      ...(sender.type === 'store' && conversation.customerEmail
        ? [
            this.prisma.reservation_threads.updateMany({
              where: { ...where, customer_mail_due_at: null },
              data: {
                customer_mail_due_at: new Date(
                  now.getTime() + REPLY_MAIL_DELAY_MS,
                ),
              },
            }),
          ]
        : []),
    ]);
    return message;
  }

  private async translateContent(
    body: string,
    sender: reservation_messages_sender,
    { customerLocale }: Conversation,
  ): Promise<MessageContent> {
    const toContent = (
      translate_status: reservation_messages_translate_status,
      translated_body: string | null = null,
    ): MessageContent => ({
      body,
      translated_body,
      translate_status,
      quick_code: null,
    });

    if (customerLocale === 'ko') {
      return toContent('skipped');
    }
    if (!this.translator.enabled) {
      return toContent('failed');
    }
    try {
      const translated = await this.translator.translate(
        body,
        recipientLocale(sender, customerLocale),
      );
      // 이미 받는 사람 언어로 쓴 글은 "원문 보기"가 필요 없다.
      return toContent('ok', translated === body ? null : translated);
    } catch (err: unknown) {
      this.logger.warn({
        event: 'reservation_message.translate_failed',
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return toContent('failed');
    }
  }

  /** 같은 그룹의 모든 행이 같은 토큰을 가지므로 한 번의 조회로 그룹 전체를 얻는다. */
  private async findByToken(
    reservationId: string,
    token: string,
  ): Promise<Conversation> {
    // Prisma는 undefined 조건을 무시해 모든 예약과 맞으므로 빈 토큰을 여기서도 막는다.
    const rows = token
      ? await this.prisma.reservations.findMany({
          where: { chat_token: token },
          select: THREAD_RESERVATION_SELECT,
        })
      : [];
    if (!rows.some((row) => row.id === reservationId)) {
      throw reservationNotFound();
    }
    return toConversation(rows);
  }

  private async findByStore(
    storeId: string,
    reservationId: string,
  ): Promise<Conversation> {
    const reservation = await this.prisma.reservations.findFirst({
      where: { id: reservationId, store_id: storeId },
      select: THREAD_RESERVATION_SELECT,
    });
    if (!reservation) {
      throw reservationNotFound();
    }
    if (!reservation.reservation_group_id) {
      return toConversation([reservation]);
    }
    return toConversation(
      await this.prisma.reservations.findMany({
        where: {
          reservation_group_id: reservation.reservation_group_id,
          store_id: storeId,
        },
        select: THREAD_RESERVATION_SELECT,
      }),
    );
  }
}

const toConversation = (rows: ThreadReservationRow[]): Conversation => {
  const representative =
    rows.find((row) => row.id === row.reservation_group_id) ?? rows[0];
  return {
    id: representative.reservation_group_id ?? representative.id,
    storeId: representative.store_id,
    customerName: representative.customer_name,
    customerEmail: representative.customer_email,
    customerLocale: normalizeReservationLocale(representative.locale),
    startTime: representative.start_time,
    state: getThreadState(rows),
  };
};

/** text와 quickCode 중 하나만 받는다. quickCode면 빈 문자열을 돌려준다. */
const readText = (dto: SendMessageDto): string => {
  const text = dto.text?.trim() ?? '';
  if (Boolean(text) === Boolean(dto.quickCode)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'text와 quickCode 중 하나만 보내 주세요.',
    });
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new BadRequestException({
      code: 'MESSAGE_TOO_LONG',
      message: `메시지는 ${MAX_MESSAGE_LENGTH}자까지 보낼 수 있습니다.`,
      details: { max: MAX_MESSAGE_LENGTH },
    });
  }
  return text;
};

const quickReplyContent = (
  code: string,
  sender: reservation_messages_sender,
  { customerLocale }: Conversation,
  store: MessageStoreInfo | undefined,
): MessageContent => {
  const replies =
    sender === 'store'
      ? new Map(
          Object.entries(STORE_QUICK_REPLIES).map(([k, v]) => [k, v.text]),
        )
      : new Map(Object.entries(CUSTOMER_QUICK_REPLIES));
  const template = replies.get(code);
  const text =
    template && fillQuickReply(template, store?.openState.closesToday ?? null);
  if (!text) {
    throw new BadRequestException({
      code: 'QUICK_REPLY_UNAVAILABLE',
      message: '지금 보낼 수 없는 빠른 답장입니다.',
    });
  }

  const senderLocale = sender === 'store' ? 'ko' : customerLocale;
  return {
    body: text[senderLocale],
    translated_body:
      customerLocale === 'ko'
        ? null
        : text[recipientLocale(sender, customerLocale)],
    translate_status: 'skipped',
    quick_code: code,
  };
};

const reservationNotFound = () =>
  new NotFoundException({
    code: 'RESERVATION_NOT_FOUND',
    message: '예약을 찾을 수 없습니다.',
  });
