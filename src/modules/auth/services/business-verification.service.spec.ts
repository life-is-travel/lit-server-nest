import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BusinessVerificationService } from './business-verification.service';

const createService = (key = 'key+/=') => {
  const configService = { getOrThrow: jest.fn().mockReturnValue(key) };
  return {
    service: new BusinessVerificationService(configService as never),
    configService,
  };
};

const ntsReply = (item: Record<string, string> | undefined, ok = true) =>
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    text: () => Promise.resolve('error'),
    json: () => Promise.resolve({ data: item ? [item] : [] }),
  } as unknown as Response);

describe('BusinessVerificationService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('하이픈을 빼고 국세청에 묻고, 서비스키는 인코딩해 쿼리로 보낸다', async () => {
    const fetchSpy = ntsReply({
      b_no: '1234567890',
      b_stt_cd: '01',
      tax_type: '부가가치세 일반과세자',
    });

    const result = await createService().service.getStatus('123-45-67890');

    expect(result).toEqual({
      businessNumber: '1234567890',
      status: 'active',
      isActive: true,
      taxType: '부가가치세 일반과세자',
    });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('serviceKey=key%2B%2F%3D');
    expect(JSON.parse(init.body as string)).toEqual({ b_no: ['1234567890'] });
  });

  it('공공데이터포털 공용 키(DATA_GO_KR_SERVICE_KEY)를 쓰고, Encoding 키도 두 번 인코딩하지 않는다', async () => {
    const fetchSpy = ntsReply({ b_no: '1234567890', b_stt_cd: '01' });
    const { service, configService } = createService('key%2B%2F%3D');

    await service.getStatus('1234567890');

    expect(configService.getOrThrow).toHaveBeenCalledWith(
      'DATA_GO_KR_SERVICE_KEY',
    );
    const [url] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('serviceKey=key%2B%2F%3D&');
  });

  it.each([
    ['02', 'suspended'],
    ['03', 'closed'],
    ['', 'unregistered'],
  ])('상태코드 %p 는 %s 로 보고 가입을 거절한다', async (code, status) => {
    ntsReply({ b_no: '1234567890', b_stt_cd: code, tax_type: '' });
    const { service } = createService();

    await expect(service.getStatus('1234567890')).resolves.toMatchObject({
      status,
      isActive: false,
    });
    await expect(service.assertActive('1234567890')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('10자리가 아니면 국세청에 묻지 않고 400', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(
      createService().service.getStatus('12345'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('국세청 HTTP 오류·네트워크 오류·빈 응답은 503 (확인 없이 통과시키지 않음)', async () => {
    const { service } = createService();

    ntsReply(undefined, false);
    await expect(service.assertActive('1234567890')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));
    await expect(service.assertActive('1234567890')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    ntsReply(undefined);
    await expect(service.assertActive('1234567890')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
