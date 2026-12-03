import { stores_business_type } from '@prisma/client';
import { buildOwnerAlertEmbed, OwnerAlertService } from './owner-alert.service';

const store = {
  id: 'store_1',
  business_name: '버터베이커리',
  representative_name: '홍길동',
  business_type: stores_business_type.CAFE,
  business_number: '1234567890',
  address: '서울 마포구 양화로 1',
  detail_address: '1층',
  phone_number: '01012345678',
  store_phone_number: null,
};

const createService = (url?: string) =>
  new OwnerAlertService({ get: jest.fn().mockReturnValue(url) } as never);

describe('OwnerAlertService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('신규 가입 embed에 매장·점주 정보를 담고 사업자번호는 하이픈으로 보여준다', () => {
    const embed = buildOwnerAlertEmbed({
      kind: 'registered',
      ownerEmail: 'owner@example.com',
      store,
    });

    expect(embed.title).toBe('🎉 신규 점주 가입 — 버터베이커리');
    const values = Object.fromEntries(
      embed.fields.map((f) => [f.name, f.value]),
    );
    expect(values['사업자번호']).toBe('123-45-67890 (계속사업자 확인됨)');
    expect(values['점주 이메일']).toBe('owner@example.com');
    expect(values['주소']).toBe('서울 마포구 양화로 1 1층');
    expect(values['매장 전화']).toBe('-');
    expect(values['업종']).toBe('카페');
  });

  it('탈퇴 embed는 폐점된 매장 이름을 줄마다 적는다', () => {
    const embed = buildOwnerAlertEmbed({
      kind: 'withdrawn',
      ownerEmail: 'owner@example.com',
      storeNames: ['버터베이커리', '슬로우버터'],
    });

    expect(embed.fields[1]).toEqual({
      name: '폐점된 매장 (2)',
      value: '버터베이커리\n슬로우버터',
    });
  });

  it('웹훅 URL이 없으면 보내지 않는다', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    await createService(undefined).send({
      kind: 'store_closed',
      ownerEmail: 'owner@example.com',
      storeName: '버터베이커리',
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('웹훅으로 embed를 POST하고, 실패해도 notify는 예외를 던지지 않는다', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: false, status: 500 } as Response);
    const service = createService('https://discord.example/webhook');

    expect(() =>
      service.notify({ kind: 'registered', ownerEmail: 'o@e.com', store }),
    ).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://discord.example/webhook');
    const body = JSON.parse(init.body as string) as {
      embeds: Array<{ title: string }>;
    };
    expect(body.embeds[0].title).toContain('버터베이커리');
  });
});
