import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  admin_messages,
  admin_messages_kind,
  admin_messages_status,
  Prisma,
  reservations_status,
} from '@prisma/client';
import { PrismaService } from '../../../common/database/prisma.service';
import {
  localizedStoreName,
  resolveReservationMailLocale,
  type ReservationMailLocale,
} from '../../auth/services/reservation-created-mail';
import { isReviewMessageHourKst } from '../../notifications/notifications.service';
import { toNameTranslations } from '../../reservations/services/reservation-mail-store';
import {
  AdminMessageItemDto,
  AdminMessageListQueryDto,
  AdminMessageListResponseDto,
  SendAdminMessagesDto,
  SendAdminMessagesResponseDto,
} from '../dto/admin-message.dto';
import {
  ADMIN_MESSAGE_MAIL_SUBJECTS,
  fillText,
  formatMessageTime,
  resolveContact,
  type AdminMessageContact,
} from '../utils/admin-message.util';
import { AdminMessageSenderService } from './admin-message-sender.service';

const SEND_CONCURRENCY = 5;

const CANCELLED_STATUSES: reservations_status[] = [
  reservations_status.cancelled,
  reservations_status.rejected,
];

const RESERVATION_SELECT = {
  id: true,
  reservation_group_id: true,
  customer_name: true,
  customer_phone: true,
  customer_email: true,
  locale: true,
  status: true,
  start_time: true,
  end_time: true,
  stores: {
    select: {
      business_name: true,
      store_translations: {
        where: { field: 'business_name' },
        select: { locale: true, text: true },
      },
    },
  },
} satisfies Prisma.reservationsSelect;

type ReservationRow = Prisma.reservationsGetPayload<{
  select: typeof RESERVATION_SELECT;
}>;

/** 예약 그룹 하나 = 손님에게 갈 메시지 한 통 */
type Draft = {
  reservationId: string;
  locale: ReservationMailLocale;
  contact: AdminMessageContact | null;
  text: string | null;
  skipReason: string | null;
};
type SendableDraft = Draft & { contact: AdminMessageContact; text: string };

/** F-029 관리자 예약 안내 메시지 (docs/api/admin/messages.md). */
@Injectable()
export class AdminMessageService {
  private readonly logger = new Logger(AdminMessageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: AdminMessageSenderService,
  ) {}

  async send(
    adminId: string,
    dto: SendAdminMessagesDto,
  ): Promise<SendAdminMessagesResponseDto> {
    if (!dto.dryRun) {
      const stored = await this.findStored(dto.requestId);
      if (stored.length > 0) return toStoredResponse(dto.requestId, stored);
    }

    const drafts = await this.buildDrafts(dto);
    const sendable = drafts.filter(isSendable);

    if (dto.dryRun) {
      return toResponse(
        dto.requestId,
        true,
        drafts.map((draft) => toItem(draft, 'ready')),
      );
    }

    this.assertCanSend(sendable);

    try {
      await this.prisma.admin_messages.createMany({
        data: drafts.map((draft) => ({
          request_id: dto.requestId,
          admin_id: adminId,
          reservation_id: draft.reservationId,
          kind: dto.kind,
          channel: draft.contact?.channel ?? null,
          locale: draft.locale,
          body: draft.text,
          status: draft.skipReason
            ? admin_messages_status.skipped
            : admin_messages_status.pending,
          reason: draft.skipReason,
        })),
      });
    } catch (err: unknown) {
      // 같은 요청이 동시에 와서 먼저 저장된 경우 — 그쪽이 보내므로 여기서는 보내지 않는다.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return toStoredResponse(
          dto.requestId,
          await this.findStored(dto.requestId),
        );
      }
      throw err;
    }

    const sent = new Map<string, AdminMessageItemDto>();
    for (let i = 0; i < sendable.length; i += SEND_CONCURRENCY) {
      await Promise.all(
        sendable.slice(i, i + SEND_CONCURRENCY).map(async (draft) => {
          sent.set(draft.reservationId, await this.sendOne(dto, draft));
        }),
      );
    }

    const response = toResponse(
      dto.requestId,
      false,
      drafts.map(
        (draft) => sent.get(draft.reservationId) ?? toItem(draft, 'skipped'),
      ),
    );
    this.logger.log({
      event: 'admin_message.sent',
      requestId: dto.requestId,
      adminId,
      kind: dto.kind,
      ...response.summary,
    });
    return response;
  }

  async list(
    query: AdminMessageListQueryDto,
  ): Promise<AdminMessageListResponseDto> {
    const where = query.reservationId
      ? { reservation_id: await this.toGroupKey(query.reservationId) }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.admin_messages.count({ where }),
      this.prisma.admin_messages.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id.toString(),
        requestId: row.request_id,
        adminId: row.admin_id,
        kind: row.kind,
        createdAt: row.created_at,
        ...rowToItem(row),
      })),
      page: query.page,
      limit: query.limit,
      total,
    };
  }

  private findStored(requestId: string): Promise<admin_messages[]> {
    return this.prisma.admin_messages.findMany({
      where: { request_id: requestId },
      orderBy: { id: 'asc' },
    });
  }

  private async toGroupKey(reservationId: string): Promise<string> {
    const row = await this.prisma.reservations.findUnique({
      where: { id: reservationId },
      select: { reservation_group_id: true },
    });
    return row?.reservation_group_id ?? reservationId;
  }

  private async buildDrafts(dto: SendAdminMessagesDto): Promise<Draft[]> {
    const rows = await this.prisma.reservations.findMany({
      where: { id: { in: dto.reservationIds } },
      select: RESERVATION_SELECT,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const missing = dto.reservationIds.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      throw new NotFoundException({
        code: 'RESERVATION_NOT_FOUND',
        message: '예약을 찾을 수 없습니다.',
        details: { reservationIds: missing },
      });
    }

    // 요청 순서를 지키면서 그룹마다 첫 행만 남긴다.
    const groups = new Map<string, ReservationRow>();
    for (const id of dto.reservationIds) {
      const row = byId.get(id)!;
      const key = row.reservation_group_id ?? row.id;
      if (!groups.has(key)) groups.set(key, row);
    }

    const notCancelled =
      dto.kind === admin_messages_kind.cancel
        ? await this.findGroupsNotCancelled(rows)
        : new Set<string>();

    const missingLocales = new Set<ReservationMailLocale>();
    const drafts = [...groups].map(([key, row]): Draft => {
      const locale = resolveReservationMailLocale(row.locale);
      const contact = resolveContact(row);
      const template = dto.texts[locale]?.trim();
      const base = { reservationId: key, locale, contact, text: null };

      if (!contact) return { ...base, skipReason: 'NO_CONTACT' };
      if (notCancelled.has(key)) {
        return { ...base, skipReason: 'NOT_CANCELLED' };
      }
      if (!template) {
        missingLocales.add(locale);
        return { ...base, skipReason: 'TEXT_MISSING' };
      }
      if (!row.end_time && template.includes('{end}')) {
        return { ...base, skipReason: 'NO_END_TIME' };
      }
      return {
        ...base,
        skipReason: null,
        text: fillText(template, {
          name: row.customer_name,
          store: localizedStoreName(
            row.stores.business_name,
            toNameTranslations(row.stores.store_translations),
            locale,
          ),
          start: formatMessageTime(row.start_time, locale),
          end: row.end_time ? formatMessageTime(row.end_time, locale) : '',
        }),
      };
    });

    if (missingLocales.size > 0) {
      throw new BadRequestException({
        code: 'TEXT_MISSING',
        message: '받는 손님 언어의 문장이 비어 있습니다.',
        details: { locales: [...missingLocales] },
      });
    }
    return drafts;
  }

  /** 취소·거절되지 않은 행이 하나라도 있는 그룹. 요청에 없는 그룹 멤버까지 본다. */
  private async findGroupsNotCancelled(
    rows: ReservationRow[],
  ): Promise<Set<string>> {
    const groupIds = [
      ...new Set(
        rows.flatMap((row) =>
          row.reservation_group_id ? [row.reservation_group_id] : [],
        ),
      ),
    ];
    const members = groupIds.length
      ? await this.prisma.reservations.findMany({
          where: { reservation_group_id: { in: groupIds } },
          select: { id: true, reservation_group_id: true, status: true },
        })
      : [];
    return new Set(
      [...rows, ...members]
        .filter(
          (row) => !row.status || !CANCELLED_STATUSES.includes(row.status),
        )
        .map((row) => row.reservation_group_id ?? row.id),
    );
  }

  private assertCanSend(sendable: SendableDraft[]): void {
    const channels = [...new Set(sendable.map((d) => d.contact.channel))];
    const unconfigured = channels.filter((c) => !this.sender.isConfigured(c));
    if (unconfigured.length > 0) {
      throw new ServiceUnavailableException({
        code: 'MESSAGE_CONFIG_MISSING',
        message: '메시지 발송 설정이 누락되었습니다.',
        details: { channels: unconfigured },
      });
    }
    if (sendable.length > 1 && !isReviewMessageHourKst()) {
      throw new ConflictException({
        code: 'QUIET_HOURS',
        message: '여러 명에게는 한국 시각 09~21시에만 보낼 수 있습니다.',
      });
    }
  }

  private async sendOne(
    dto: SendAdminMessagesDto,
    draft: SendableDraft,
  ): Promise<AdminMessageItemDto> {
    const result = await this.sender.send(draft.contact, {
      subject: ADMIN_MESSAGE_MAIL_SUBJECTS[dto.kind][draft.locale],
      text: draft.text,
    });
    const status = result.accepted
      ? admin_messages_status.accepted
      : admin_messages_status.failed;
    try {
      await this.prisma.admin_messages.update({
        where: {
          request_id_reservation_id: {
            request_id: dto.requestId,
            reservation_id: draft.reservationId,
          },
        },
        data: {
          status,
          reason: result.reason,
          provider_message_id: result.providerMessageId,
        },
      });
    } catch (err: unknown) {
      // 이미 보낸 뒤라 되돌릴 수 없다. 행은 pending으로 남고 다시 보내지 않는다.
      this.logger.error({
        event: 'admin_message.result_save_failed',
        requestId: dto.requestId,
        reservationId: draft.reservationId,
        status,
        error: err instanceof Error ? err.name : 'unknown',
      });
    }
    return { ...toItem(draft, status), reason: result.reason };
  }
}

function isSendable(draft: Draft): draft is SendableDraft {
  return draft.skipReason === null;
}

function toItem(
  draft: Draft,
  status: AdminMessageItemDto['status'],
): AdminMessageItemDto {
  return {
    reservationId: draft.reservationId,
    locale: draft.locale,
    channel: draft.contact?.channel ?? null,
    text: draft.text,
    status: draft.skipReason ? 'skipped' : status,
    reason: draft.skipReason,
  };
}

function rowToItem(row: admin_messages): AdminMessageItemDto {
  return {
    reservationId: row.reservation_id,
    locale: row.locale,
    channel: row.channel,
    text: row.body,
    status: row.status,
    reason: row.reason,
  };
}

function toStoredResponse(
  requestId: string,
  rows: admin_messages[],
): SendAdminMessagesResponseDto {
  return toResponse(requestId, false, rows.map(rowToItem));
}

function toResponse(
  requestId: string,
  dryRun: boolean,
  items: AdminMessageItemDto[],
): SendAdminMessagesResponseDto {
  const summary = { ready: 0, pending: 0, accepted: 0, failed: 0, skipped: 0 };
  for (const item of items) summary[item.status] += 1;
  return { requestId, dryRun, summary, items };
}
