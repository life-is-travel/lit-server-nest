import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const NTS_STATUS_URL = 'https://api.odcloud.kr/api/nts-businessman/v1/status';
// 국세청 API가 가끔 15초 넘게 멈춘다 — 가입 요청을 붙잡아 두지 않도록 10초에 끊는다.
const NTS_TIMEOUT_MS = 10_000;

export type BusinessStatus = 'active' | 'suspended' | 'closed' | 'unregistered';

export interface BusinessStatusResult {
  businessNumber: string;
  status: BusinessStatus;
  isActive: boolean;
  /** 국세청이 준 과세 유형 문구(등록되지 않은 번호면 그 안내 문구) */
  taxType: string | null;
}

const STATUS_BY_CODE: Record<string, BusinessStatus> = {
  '01': 'active',
  '02': 'suspended',
  '03': 'closed',
};

const NOT_ACTIVE_MESSAGE: Record<Exclude<BusinessStatus, 'active'>, string> = {
  suspended: '휴업 중인 사업자는 가입할 수 없습니다.',
  closed: '폐업한 사업자는 가입할 수 없습니다.',
  unregistered: '국세청에 등록되지 않은 사업자등록번호입니다.',
};

interface NtsStatusResponse {
  data?: Array<{ b_no?: string; b_stt_cd?: string; tax_type?: string }>;
}

/**
 * 국세청 사업자등록 상태 조회(공공데이터포털).
 * 서비스키를 앱에 두지 않으려고 서버가 대신 호출하고, 가입·매장 추가 때도 서버가 직접 확인한다.
 */
@Injectable()
export class BusinessVerificationService {
  private readonly logger = new Logger(BusinessVerificationService.name);

  constructor(private readonly configService: ConfigService) {}

  async getStatus(rawBusinessNumber: string): Promise<BusinessStatusResult> {
    const businessNumber = normalizeBusinessNumber(rawBusinessNumber);
    const rawKey = this.configService.getOrThrow<string>(
      'DATA_GO_KR_SERVICE_KEY',
    );
    // Encoding 키(%가 들어 있음)를 넣어도 두 번 인코딩되지 않게 한 번 풀어서 쓴다.
    const serviceKey = rawKey.includes('%')
      ? decodeURIComponent(rawKey)
      : rawKey;
    const url = `${NTS_STATUS_URL}?serviceKey=${encodeURIComponent(serviceKey)}&returnType=JSON`;

    let json: NtsStatusResponse;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ b_no: [businessNumber] }),
        signal: AbortSignal.timeout(NTS_TIMEOUT_MS),
      });
      if (!res.ok) {
        this.logger.error(`NTS status HTTP ${res.status}: ${await res.text()}`);
        throw unavailable();
      }
      json = (await res.json()) as NtsStatusResponse;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error(`NTS status network error: ${String(error)}`);
      throw unavailable();
    }

    const item = json.data?.[0];
    if (!item) {
      this.logger.error(`NTS status empty response: ${JSON.stringify(json)}`);
      throw unavailable();
    }

    const status = STATUS_BY_CODE[item.b_stt_cd ?? ''] ?? 'unregistered';
    return {
      businessNumber,
      status,
      isActive: status === 'active',
      taxType: item.tax_type?.trim() || null,
    };
  }

  /** 계속사업자가 아니면 가입·매장 추가를 거절한다. */
  async assertActive(businessNumber: string): Promise<void> {
    const result = await this.getStatus(businessNumber);
    if (result.isActive) return;

    throw new BadRequestException({
      code: 'BUSINESS_NOT_ACTIVE',
      message:
        NOT_ACTIVE_MESSAGE[result.status as Exclude<BusinessStatus, 'active'>],
      details: { status: result.status },
    });
  }
}

export function normalizeBusinessNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 10) {
    throw new BadRequestException({
      code: 'INVALID_BUSINESS_NUMBER',
      message: '사업자등록번호는 숫자 10자리입니다.',
    });
  }
  return digits;
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'BUSINESS_VERIFICATION_UNAVAILABLE',
    message: '지금은 국세청 확인이 어렵습니다. 잠시 후 다시 시도해 주세요.',
  });
}
