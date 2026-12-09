import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  Prisma,
  reservations_status,
  store_staff_status,
  store_status_status,
  stores,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/database/prisma.service';
import {
  OwnerSessionResponseDto,
  OwnerStoreSummaryDto,
  RefreshAccessTokenResponseDto,
} from './dto/auth-response.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { AddStoreDto } from './dto/owner-store.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { SendEmailVerificationDto } from './dto/send-email-verification.dto';
import { VerifyEmailCodeDto } from './dto/verify-email-code.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { EmailVerificationService } from './services/email-verification.service';
import { MailService } from './services/mail.service';
import { PasswordService } from './services/password.service';
import { TokenService } from './services/token.service';
import { OwnerAlertService } from './services/owner-alert.service';
import { LandingRebuildService } from './services/landing-rebuild.service';
import {
  BusinessVerificationService,
  normalizeBusinessNumber,
} from './services/business-verification.service';
import { createFallbackStoreSlug, slugify } from './utils/slug.util';

type EmailVerificationSentResponse = {
  email: string;
  expiresIn: number;
};

type EmailVerifiedResponse = {
  verified: true;
  email: string;
};

type LogoutResponse = {
  message: string;
};

type ChangePasswordResponse = {
  message: string;
};

type WithdrawResponse = {
  message: string;
};

type OwnerRecord = {
  id: string;
  email: string;
  password_hash: string;
};

// 탈퇴를 막는 진행 중 예약 상태. 이 상태의 예약은 고객 짐/결제가 걸려 있다.
const ACTIVE_RESERVATION_STATUSES: reservations_status[] = [
  reservations_status.pending,
  reservations_status.pending_approval,
  reservations_status.confirmed,
  reservations_status.in_progress,
];

const WITHDRAWN_STORE_NAME = '폐점한 매장';
const WITHDRAWN_STAFF_NAME = '탈퇴한 직원';
const WITHDRAWN_EMAIL_DOMAIN = 'withdrawn.invalid';

const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MINUTES = 10;
/** 새 refresh 토큰을 준 뒤 이전 토큰을 더 받아주는 시간(응답 유실·동시 요청 대비) */
const ROTATED_REFRESH_GRACE_MS = 5 * 60_000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly mailService: MailService,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly businessVerificationService: BusinessVerificationService,
    private readonly ownerAlertService: OwnerAlertService,
    private readonly landingRebuildService: LandingRebuildService,
  ) {}

  /** 가입 전 사업자 상태 조회 — 앱이 국세청을 직접 부르지 않도록 서버가 대신 묻는다. */
  getBusinessStatus(businessNumber: string) {
    return this.businessVerificationService.getStatus(businessNumber);
  }

  async sendEmailVerification(
    dto: SendEmailVerificationDto,
  ): Promise<EmailVerificationSentResponse> {
    const email = dto.email.trim().toLowerCase();
    await this.assertEmailAvailable(email);

    const code = this.emailVerificationService.generateCode();

    try {
      await this.emailVerificationService.saveCode(email, code);
    } catch (error) {
      throw this.emailVerificationService.toSaveError(error);
    }

    await this.mailService.sendVerificationEmail(email, code);

    return {
      email,
      expiresIn: this.emailVerificationService.getExpiresInSeconds(),
    };
  }

  async verifyEmailCode(
    dto: VerifyEmailCodeDto,
  ): Promise<EmailVerifiedResponse> {
    const email = dto.email.trim().toLowerCase();

    await this.emailVerificationService.verifyCode(email, dto.code.trim());

    return {
      verified: true,
      email,
    };
  }

  /** 회원가입: 점주와 첫 매장을 함께 만든다(F-026). */
  async register(dto: RegisterDto): Promise<OwnerSessionResponseDto> {
    const email = dto.email.trim().toLowerCase();

    await this.emailVerificationService.assertEmailVerified(email);
    await this.assertEmailAvailable(email);
    await this.assertBusinessVerified(dto.businessNumber);

    const passwordHash = await this.passwordService.hash(dto.password);
    const ownerId = `owner_${randomUUID()}`;

    const createdStore = await this.prisma.$transaction(async (tx) => {
      await tx.owners.create({
        data: { id: ownerId, email, password_hash: passwordHash },
      });
      // 첫 매장은 기존 매장들처럼 stores.email에 점주 이메일을 남긴다(관리자 화면 호환).
      return this.createStoreInTx(tx, ownerId, dto, email);
    });

    this.ownerAlertService.notify({
      kind: 'registered',
      ownerEmail: email,
      store: createdStore,
    });

    return this.issueOwnerSession({ id: ownerId, email }, createdStore);
  }

  /**
   * 점주 로그인(F-026). 잠금 정책은 기존과 같고 owners에 기록한다.
   * 열린 매장 중 최근에 쓴 매장의 토큰을 발급하고 매장 목록을 함께 준다.
   */
  async login(dto: LoginDto): Promise<OwnerSessionResponseDto> {
    const email = dto.email.trim().toLowerCase();
    const owner = await this.prisma.owners.findUnique({ where: { email } });

    if (!owner || owner.withdrawn_at) {
      throw this.authenticationFailed();
    }

    if (owner.login_locked_until && owner.login_locked_until > new Date()) {
      throw this.accountLocked(owner.login_locked_until);
    }

    const passwordMatched = await this.passwordService.compare(
      dto.password,
      owner.password_hash,
    );

    if (!passwordMatched) {
      const nextFailedCount = owner.login_count + 1;
      const shouldLock = nextFailedCount >= MAX_LOGIN_FAILURES;
      const lockedUntil = shouldLock
        ? this.addMinutes(new Date(), LOGIN_LOCK_MINUTES)
        : null;

      await this.prisma.owners.update({
        where: { id: owner.id },
        data: {
          login_count: nextFailedCount,
          login_locked_until: lockedUntil,
          updated_at: new Date(),
        },
      });

      if (shouldLock) {
        throw this.accountLocked(lockedUntil);
      }

      throw this.authenticationFailed(
        Math.max(MAX_LOGIN_FAILURES - nextFailedCount, 0),
      );
    }

    const store = await this.findMostRecentOpenStore(owner.id);

    if (!store) {
      throw this.authenticationFailed();
    }

    await this.prisma.owners.update({
      where: { id: owner.id },
      data: {
        last_login_at: new Date(),
        login_count: 0,
        login_locked_until: null,
        updated_at: new Date(),
      },
    });

    return this.issueOwnerSession(owner, store);
  }

  /** 같은 점주의 열린 매장 목록(F-026). */
  async listOwnerStores(storeId: string): Promise<OwnerStoreSummaryDto[]> {
    const owner = await this.findOwnerOfStore(storeId);
    return this.findOpenStoreSummaries(owner.id);
  }

  /**
   * 같은 점주의 다른 매장 토큰을 발급한다(F-026).
   * 이전 매장의 점주 refresh 토큰을 넘기면 같은 점주 것일 때만 지운다.
   */
  async switchStore(
    storeId: string,
    targetStoreId: string,
    previousRefreshToken?: string,
  ): Promise<OwnerSessionResponseDto> {
    const owner = await this.findOwnerOfStore(storeId);
    const target = await this.prisma.stores.findFirst({
      where: { id: targetStoreId, owner_id: owner.id, closed_at: null },
    });

    if (!target) {
      throw new NotFoundException({
        code: 'STORE_NOT_FOUND',
        message: '점포를 찾을 수 없습니다.',
      });
    }

    if (previousRefreshToken) {
      await this.prisma.refresh_tokens.deleteMany({
        where: {
          token: previousRefreshToken,
          staff_id: null,
          stores: { owner_id: owner.id },
        },
      });
    }

    return this.issueOwnerSession(owner, target);
  }

  /** 같은 점주 아래 매장을 추가하고 그 매장 토큰을 발급한다(F-026). */
  async addStore(
    storeId: string,
    dto: AddStoreDto,
  ): Promise<OwnerSessionResponseDto> {
    const owner = await this.findOwnerOfStore(storeId);
    await this.assertBusinessVerified(dto.businessNumber);

    const createdStore = await this.prisma.$transaction((tx) =>
      this.createStoreInTx(tx, owner.id, dto, null),
    );

    this.ownerAlertService.notify({
      kind: 'store_added',
      ownerEmail: owner.email,
      store: createdStore,
    });

    return this.issueOwnerSession(owner, createdStore);
  }

  /** 점주 비밀번호 변경. 그 점주 모든 매장의 점주 세션을 끊는다(직원 세션은 유지). */
  async changePassword(
    storeId: string,
    dto: ChangePasswordDto,
  ): Promise<ChangePasswordResponse> {
    const owner = await this.findOwnerOfStore(storeId);
    await this.assertOwnerPassword(owner, dto.currentPassword);

    const newPasswordHash = await this.passwordService.hash(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      await tx.owners.update({
        where: { id: owner.id },
        data: { password_hash: newPasswordHash, updated_at: new Date() },
      });

      await tx.refresh_tokens.deleteMany({
        where: { staff_id: null, stores: { owner_id: owner.id } },
      });
    });

    return {
      message: '비밀번호가 변경되었습니다.',
    };
  }

  /**
   * 점주 회원탈퇴(F-026): 점주 계정을 지우고 그 점주의 모든 매장을 폐점한다.
   * 거래기록 보관 의무(예약·결제·정산서)와 고객 데이터(리뷰)는 남기고
   * 점주 개인·사업자 정보만 비우는 익명화 방식이다. stores 행은 FK 때문에 삭제하지 않는다.
   */
  async withdraw(storeId: string, dto: WithdrawDto): Promise<WithdrawResponse> {
    const owner = await this.findOwnerOfStore(storeId);
    await this.assertOwnerPassword(owner, dto.password);

    // 로그인할 수 없는 무작위 해시. 원래 비밀번호 해시는 보존하지 않는다.
    const unusablePasswordHash = await this.passwordService.hash(randomUUID());

    // 폐점하면 매장명이 익명화되므로 알림용 이름은 그 전에 읽어 둔다.
    let closedStoreNames: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      const openStores = await tx.stores.findMany({
        where: { owner_id: owner.id, closed_at: null },
        select: { id: true, business_name: true },
      });
      const storeIds = openStores.map((store) => store.id);
      closedStoreNames = openStores.map((store) => store.business_name);

      // 예약 생성과의 경쟁을 막기 위해 검사도 트랜잭션 안에서 한다.
      await this.assertNoActiveReservations(tx, storeIds);

      for (const id of storeIds) {
        await this.closeStoreInTx(tx, id, unusablePasswordHash);
      }

      await tx.store_push_devices.deleteMany({ where: { owner_id: owner.id } });

      const now = new Date();
      await tx.owners.update({
        where: { id: owner.id },
        data: {
          email: `withdrawn_${owner.id}@${WITHDRAWN_EMAIL_DOMAIN}`,
          password_hash: unusablePasswordHash,
          login_count: 0,
          login_locked_until: null,
          withdrawn_at: now,
          updated_at: now,
        },
      });
    });

    this.ownerAlertService.notify({
      kind: 'withdrawn',
      ownerEmail: owner.email,
      storeNames: closedStoreNames,
    });
    // 폐점 매장을 랜딩 정적 페이지·가이드 목록에서도 빼도록 재빌드
    this.landingRebuildService.request('withdrawn');

    return {
      message: '회원탈퇴가 완료되었습니다.',
    };
  }

  /**
   * 매장 하나만 폐점한다(F-026). 점주의 마지막 열린 매장이면 회원탈퇴를 쓰게 한다.
   * 폐점한 매장 토큰은 더 쓸 수 없으므로, 남은 매장 중 최근 매장의 세션을 바로 발급한다.
   */
  async closeStore(
    storeId: string,
    dto: WithdrawDto,
  ): Promise<OwnerSessionResponseDto> {
    const owner = await this.findOwnerOfStore(storeId);
    await this.assertOwnerPassword(owner, dto.password);

    const unusablePasswordHash = await this.passwordService.hash(randomUUID());
    let closedStoreName = storeId;

    await this.prisma.$transaction(async (tx) => {
      const openStoreCount = await tx.stores.count({
        where: { owner_id: owner.id, closed_at: null },
      });

      if (openStoreCount <= 1) {
        throw new ConflictException({
          code: 'LAST_STORE',
          message:
            '마지막 매장은 폐점할 수 없습니다. 계정을 지우려면 회원탈퇴를 이용해주세요.',
        });
      }

      await this.assertNoActiveReservations(tx, [storeId]);
      const closing = await tx.stores.findUnique({
        where: { id: storeId },
        select: { business_name: true },
      });
      closedStoreName = closing?.business_name ?? storeId;
      await this.closeStoreInTx(tx, storeId, unusablePasswordHash);
    });

    this.ownerAlertService.notify({
      kind: 'store_closed',
      ownerEmail: owner.email,
      storeName: closedStoreName,
    });
    this.landingRebuildService.request('store_closed');

    const nextStore = await this.findMostRecentOpenStore(owner.id);
    if (!nextStore) {
      // 위 트랜잭션에서 열린 매장이 2개 이상임을 확인했으므로 동시 폐점 경쟁에서만 생긴다.
      throw new NotFoundException({
        code: 'STORE_NOT_FOUND',
        message: '점포를 찾을 수 없습니다.',
      });
    }

    return this.issueOwnerSession(owner, nextStore);
  }

  async logout(dto: RefreshTokenDto): Promise<LogoutResponse> {
    const result = await this.prisma.refresh_tokens.deleteMany({
      where: { token: dto.refreshToken },
    });

    if (result.count === 0) {
      throw new NotFoundException({
        code: 'TOKEN_NOT_FOUND',
        message: '유효하지 않은 Refresh Token입니다.',
      });
    }

    return {
      message: '로그아웃이 완료되었습니다.',
    };
  }

  async refresh(dto: RefreshTokenDto): Promise<RefreshAccessTokenResponseDto> {
    const payload = this.tokenService.verifyRefreshToken(dto.refreshToken);
    const tokenRecord = await this.prisma.refresh_tokens.findFirst({
      where: { token: dto.refreshToken },
    });

    if (!tokenRecord) {
      throw new UnauthorizedException({
        code: 'TOKEN_NOT_FOUND',
        message: 'Refresh Token을 찾을 수 없습니다.',
      });
    }

    if (tokenRecord.expires_at <= new Date()) {
      await this.prisma.refresh_tokens.deleteMany({
        where: { token: dto.refreshToken },
      });

      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED',
        message: 'Refresh Token이 만료되었습니다.',
      });
    }

    if (tokenRecord.staff_id) {
      const session = await this.refreshStaffSession(
        tokenRecord.store_id,
        tokenRecord.staff_id,
      );
      if (!dto.rotate) return session;

      const refreshToken = this.tokenService.generateStaffRefreshToken(
        tokenRecord.store_id,
        tokenRecord.staff_id,
      );
      await this.rotateRefreshToken(tokenRecord, refreshToken);
      return { ...session, refreshToken };
    }

    const { session, ownerEmail } = await this.refreshOwnerSession(
      tokenRecord.store_id,
      payload.storeId,
    );
    if (!dto.rotate) return session;

    const refreshToken = this.tokenService.generateRefreshToken(
      tokenRecord.store_id,
      ownerEmail,
    );
    await this.rotateRefreshToken(tokenRecord, refreshToken);
    return { ...session, refreshToken };
  }

  private async refreshOwnerSession(
    storeId: string,
    payloadStoreId: string,
  ): Promise<{ session: RefreshAccessTokenResponseDto; ownerEmail: string }> {
    const store = await this.prisma.stores.findUnique({
      where: { id: storeId },
      select: { id: true, owners: { select: { email: true } } },
    });

    if (!store || store.id !== payloadStoreId || !store.owners) {
      throw new NotFoundException({
        code: 'STORE_NOT_FOUND',
        message: '점포를 찾을 수 없습니다.',
      });
    }

    return {
      session: {
        token: this.tokenService.generateAccessToken(
          store.id,
          store.owners.email,
        ),
        expiresIn: this.tokenService.getAccessTokenExpiresInSeconds(),
      },
      ownerEmail: store.owners.email,
    };
  }

  /**
   * 쓰는 동안 로그인이 이어지도록 refresh 토큰을 새로 발급해 유효기간을 다시 시작한다.
   * 이전 토큰은 바로 지우지 않고 잠깐(ROTATED_REFRESH_GRACE_MS) 더 살려 둔다.
   * 응답이 중간에 끊기거나 같은 토큰으로 요청이 겹쳐도 로그아웃되지 않게 하기 위함이다.
   * 만료된 이전 토큰들은 이때 함께 정리한다.
   */
  private async rotateRefreshToken(
    record: {
      id: number;
      store_id: string;
      staff_id: string | null;
      expires_at: Date;
    },
    refreshToken: string,
  ): Promise<void> {
    const now = new Date();
    const graceUntil = new Date(now.getTime() + ROTATED_REFRESH_GRACE_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.refresh_tokens.create({
        data: {
          store_id: record.store_id,
          staff_id: record.staff_id,
          token: refreshToken,
          expires_at: this.tokenService.getStoreRefreshTokenExpiresAt(),
        },
      });
      if (record.expires_at > graceUntil) {
        await tx.refresh_tokens.update({
          where: { id: record.id },
          data: { expires_at: graceUntil },
        });
      }
      await tx.refresh_tokens.deleteMany({
        where: { store_id: record.store_id, expires_at: { lte: now } },
      });
    });
  }

  /** 직원(F-024) 세션 갱신. 해제된 직원·탈퇴한 매장이면 거부한다. */
  private async refreshStaffSession(
    storeId: string,
    staffId: string,
  ): Promise<RefreshAccessTokenResponseDto> {
    const staff = await this.prisma.store_staff.findFirst({
      where: {
        id: staffId,
        store_id: storeId,
        status: store_staff_status.active,
        stores: { closed_at: null },
      },
      select: { id: true },
    });

    if (!staff) {
      throw new UnauthorizedException({
        code: 'STAFF_REVOKED',
        message:
          '직원 권한이 해제되었습니다. 점주에게 새 초대코드를 받아주세요.',
      });
    }

    await this.prisma.store_staff.update({
      where: { id: staff.id },
      data: { last_active_at: new Date() },
    });

    return {
      token: this.tokenService.generateStaffAccessToken(storeId, staff.id),
      expiresIn: this.tokenService.getAccessTokenExpiresInSeconds(),
    };
  }

  private async assertEmailAvailable(email: string): Promise<void> {
    const existingOwner = await this.prisma.owners.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingOwner) {
      throw new BadRequestException({
        code: 'EMAIL_ALREADY_EXISTS',
        message: '이미 등록된 이메일입니다.',
        details: { email },
      });
    }
  }

  /**
   * 사업자번호는 필수이고, 중복이 아니며, 국세청 기준 계속사업자여야 한다.
   * 앱에서만 확인하면 API를 직접 호출해 우회할 수 있어 서버가 다시 확인한다.
   * 국세청이 응답하지 않으면 503으로 거절한다(확인 없이 가입시키지 않음).
   */
  private async assertBusinessVerified(businessNumber?: string): Promise<void> {
    const normalized = normalizeBusinessNumber(businessNumber ?? '');
    await this.assertBusinessNumberAvailable((businessNumber ?? '').trim());
    await this.businessVerificationService.assertActive(normalized);
  }

  private async assertBusinessNumberAvailable(
    businessNumber: string,
  ): Promise<void> {
    const existingStore = await this.prisma.stores.findUnique({
      where: { business_number: businessNumber },
      select: { id: true },
    });

    if (existingStore) {
      throw new BadRequestException({
        code: 'BUSINESS_NUMBER_ALREADY_EXISTS',
        message: '이미 등록된 사업자 등록번호입니다.',
        details: { businessNumber },
      });
    }
  }

  private async generateUniqueSlug(
    tx: Prisma.TransactionClient,
    businessName: string,
  ): Promise<string> {
    const base = slugify(businessName);

    if (!base) {
      return this.generateUniqueFallbackSlug(tx);
    }

    if (!(await this.slugExists(tx, base))) {
      return base;
    }

    for (let index = 2; index <= 99; index += 1) {
      const candidate = `${base}-${index}`;

      if (!(await this.slugExists(tx, candidate))) {
        return candidate;
      }
    }

    return this.generateUniqueFallbackSlug(tx, base);
  }

  private async generateUniqueFallbackSlug(
    tx: Prisma.TransactionClient,
    prefix = 'store',
  ): Promise<string> {
    let candidate = `${prefix}-${createFallbackStoreSlug().replace(/^store-/, '')}`;

    while (await this.slugExists(tx, candidate)) {
      candidate = `${prefix}-${createFallbackStoreSlug().replace(/^store-/, '')}`;
    }

    return candidate;
  }

  private async slugExists(
    tx: Prisma.TransactionClient,
    slug: string,
  ): Promise<boolean> {
    const existingStore = await tx.stores.findUnique({
      where: { slug },
      select: { id: true },
    });

    return Boolean(existingStore);
  }

  /** 토큰의 매장이 속한 점주. 탈퇴·폐점 매장이면 404. */
  private async findOwnerOfStore(storeId: string): Promise<OwnerRecord> {
    const store = await this.prisma.stores.findUnique({
      where: { id: storeId },
      select: {
        closed_at: true,
        owners: {
          select: {
            id: true,
            email: true,
            password_hash: true,
            withdrawn_at: true,
          },
        },
      },
    });

    if (
      !store ||
      store.closed_at ||
      !store.owners ||
      store.owners.withdrawn_at
    ) {
      throw new NotFoundException({
        code: 'STORE_NOT_FOUND',
        message: '점포를 찾을 수 없습니다.',
      });
    }

    return store.owners;
  }

  private async assertOwnerPassword(
    owner: OwnerRecord,
    password: string,
  ): Promise<void> {
    const passwordMatched = await this.passwordService.compare(
      password,
      owner.password_hash,
    );

    if (!passwordMatched) {
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: '현재 비밀번호가 일치하지 않습니다.',
      });
    }
  }

  private async assertNoActiveReservations(
    tx: Prisma.TransactionClient,
    storeIds: string[],
  ): Promise<void> {
    if (storeIds.length === 0) return;

    const activeCount = await tx.reservations.count({
      where: {
        store_id: { in: storeIds },
        status: { in: ACTIVE_RESERVATION_STATUSES },
      },
    });

    if (activeCount > 0) {
      throw new ConflictException({
        code: 'ACTIVE_RESERVATIONS_EXIST',
        message: '진행 중인 예약이 있어 탈퇴할 수 없습니다.',
        details: { count: activeCount },
      });
    }
  }

  /**
   * 매장 하나를 익명화·폐점한다(F-001 탈퇴 규칙). 회원탈퇴와 매장 폐점이 함께 쓴다.
   * 삭제: refresh 토큰·정산 계좌·설정·운영시간·알림·이 매장 기기 토큰
   * 보존: 예약·결제·정산서·통계·리뷰·보관함
   */
  private async closeStoreInTx(
    tx: Prisma.TransactionClient,
    storeId: string,
    unusablePasswordHash: string,
  ): Promise<void> {
    const where = { store_id: storeId };
    await tx.refresh_tokens.deleteMany({ where });
    await tx.store_settlement_accounts.deleteMany({ where });
    await tx.store_settings.deleteMany({ where });
    await tx.store_operating_hours.deleteMany({ where });
    await tx.notifications.deleteMany({ where });
    await tx.store_push_devices.deleteMany({ where });

    const now = new Date();
    // 직원 세션은 위 refresh_tokens 삭제에 포함된다. 남은 직원을 해제하고,
    // 이미 해제된 직원까지 이름을 익명화한 뒤 미사용 초대코드를 폐기한다.
    await tx.store_staff.updateMany({
      where: { store_id: storeId, status: store_staff_status.active },
      data: {
        status: store_staff_status.revoked,
        revoked_at: now,
        updated_at: now,
      },
    });
    await tx.store_staff.updateMany({
      where: { store_id: storeId },
      data: { name: WITHDRAWN_STAFF_NAME, updated_at: now },
    });
    await tx.store_staff_invite_codes.updateMany({
      where: { store_id: storeId, used_at: null, revoked_at: null },
      data: { revoked_at: now },
    });

    await tx.stores.update({
      where: { id: storeId },
      data: {
        email: `withdrawn_${storeId}@${WITHDRAWN_EMAIL_DOMAIN}`,
        password_hash: unusablePasswordHash,
        business_name: WITHDRAWN_STORE_NAME,
        store_pin_hash: null,
        store_pin_updated_at: null,
        store_pin_failed_count: 0,
        store_pin_locked_until: null,
        phone_number: null,
        store_phone_number: null,
        notification_phone: null,
        notification_phones: Prisma.DbNull,
        wants_sms_notification: false,
        business_number: null,
        representative_name: null,
        address: null,
        detail_address: null,
        latitude: null,
        longitude: null,
        description: null,
        profile_image_url: null,
        slug: null,
        closed_at: now,
        updated_at: now,
      },
    });
  }

  /** 회원가입·매장 추가 공통: 매장 행과 기본 영업 상태·설정을 만든다. */
  private async createStoreInTx(
    tx: Prisma.TransactionClient,
    ownerId: string,
    dto: AddStoreDto,
    email: string | null,
  ): Promise<stores> {
    const storeId = `store_${randomUUID()}`;
    const businessName = dto.businessName.trim();
    const slug = await this.generateUniqueSlug(tx, businessName);

    const store = await tx.stores.create({
      data: {
        id: storeId,
        owner_id: ownerId,
        email,
        phone_number: dto.phoneNumber ?? null,
        store_phone_number: dto.storePhoneNumber ?? null,
        wants_sms_notification: dto.wantsSmsNotification ?? false,
        business_number: dto.businessNumber ?? null,
        business_name: businessName,
        slug,
        representative_name: dto.representativeName ?? null,
        address: dto.address ?? null,
        detail_address: dto.detailAddress ?? null,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        business_type: dto.businessType ?? null,
        description: dto.description ?? null,
        has_completed_setup: false,
      },
    });

    await tx.store_status.create({
      data: {
        store_id: storeId,
        status: store_status_status.closed,
        reason: '신규 가입',
      },
    });

    await tx.store_settings.create({
      data: {
        store_id: storeId,
      },
    });

    return store;
  }

  /** 매장 토큰을 발급·저장하고 매장 사용 시각을 남긴 뒤 응답을 만든다. */
  private async issueOwnerSession(
    owner: Pick<OwnerRecord, 'id' | 'email'>,
    store: stores,
  ): Promise<OwnerSessionResponseDto> {
    const accessToken = this.tokenService.generateAccessToken(
      store.id,
      owner.email,
    );
    const refreshToken = this.tokenService.generateRefreshToken(
      store.id,
      owner.email,
    );

    await this.prisma.refresh_tokens.create({
      data: {
        store_id: store.id,
        token: refreshToken,
        expires_at: this.tokenService.getStoreRefreshTokenExpiresAt(),
      },
    });

    await this.prisma.stores.update({
      where: { id: store.id },
      data: { last_login_at: new Date() },
    });

    return {
      token: accessToken,
      refreshToken,
      expiresIn: this.tokenService.getAccessTokenExpiresInSeconds(),
      user_info: {
        id: store.id,
        storeId: store.id,
        role: 'owner',
        email: owner.email,
        businessName: store.business_name,
        phoneNumber: store.phone_number,
        storePhoneNumber: store.store_phone_number,
        notificationPhone: store.notification_phone,
        notificationPhones: toStringArray(store.notification_phones),
        profileImageUrl: store.profile_image_url,
        wantsSmsNotification: Boolean(store.wants_sms_notification),
        businessType: store.business_type ?? null,
        hasCompletedSetup: Boolean(store.has_completed_setup),
        businessNumber: store.business_number,
        representativeName: store.representative_name,
        address: store.address,
        detailAddress: store.detail_address,
        latitude: store.latitude ? Number(store.latitude) : null,
        longitude: store.longitude ? Number(store.longitude) : null,
        description: store.description,
        createdAt: store.created_at,
        updatedAt: store.updated_at,
      },
      stores: await this.findOpenStoreSummaries(owner.id),
    };
  }

  /** 최근에 쓴 열린 매장, 한 번도 안 썼으면 먼저 만든 매장 */
  private findMostRecentOpenStore(ownerId: string): Promise<stores | null> {
    return this.prisma.stores.findFirst({
      where: { owner_id: ownerId, closed_at: null },
      orderBy: [
        { last_login_at: { sort: 'desc', nulls: 'last' } },
        { created_at: 'asc' },
      ],
    });
  }

  private async findOpenStoreSummaries(
    ownerId: string,
  ): Promise<OwnerStoreSummaryDto[]> {
    const stores = await this.prisma.stores.findMany({
      where: { owner_id: ownerId, closed_at: null },
      orderBy: { created_at: 'asc' },
      select: {
        id: true,
        business_name: true,
        profile_image_url: true,
        has_completed_setup: true,
      },
    });

    return stores.map((store) => ({
      storeId: store.id,
      businessName: store.business_name,
      profileImageUrl: store.profile_image_url,
      hasCompletedSetup: Boolean(store.has_completed_setup),
    }));
  }

  private authenticationFailed(
    remainingAttempts?: number,
  ): UnauthorizedException {
    return new UnauthorizedException({
      code: 'AUTHENTICATION_FAILED',
      message: '이메일 또는 비밀번호가 일치하지 않습니다.',
      ...(remainingAttempts !== undefined
        ? { details: { remainingAttempts } }
        : {}),
    });
  }

  private accountLocked(lockedUntil: Date | null): UnauthorizedException {
    return new UnauthorizedException({
      code: 'ACCOUNT_LOCKED',
      message: '로그인이 잠겼습니다. 잠시 후 다시 시도해주세요.',
      details: { lockedUntil },
    });
  }

  private addMinutes(date: Date, minutes: number): Date {
    return new Date(date.getTime() + minutes * 60_000);
  }
}

// notification_phones는 JSON 컬럼이라 문자열 배열로 정규화한다.
// store-profile.mapper의 동일 헬퍼와 로직을 맞춘다.
const toStringArray = (
  value: Prisma.JsonValue | null | undefined,
): string[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
};
