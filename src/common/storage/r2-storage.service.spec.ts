import { R2StorageService } from './r2-storage.service';

const createR2 = (publicUrl?: string) => {
  const env: Record<string, string | undefined> = {
    CF_R2_ACCOUNT_ID: 'acc',
    CF_R2_BUCKET: 'bucket',
    CF_R2_ACCESS_KEY_ID: 'key',
    CF_R2_SECRET_ACCESS_KEY: 'secret',
    CF_R2_PUBLIC_URL: publicUrl,
  };
  const config = {
    get: (k: string) => env[k],
    getOrThrow: (k: string) => env[k] as string,
  };
  return new R2StorageService(config as never);
};

describe('R2StorageService.keyFromPublicUrl', () => {
  it('퍼블릭 URL에서 오브젝트 키를 꺼낸다(getPublicUrl의 반대)', () => {
    const r2 = createR2('https://cdn.example.com/');
    const url = r2.getPublicUrl(
      'reservations/store_1/luggage/a b.jpg',
    ) as string;

    expect(r2.keyFromPublicUrl(url)).toBe(
      'reservations/store_1/luggage/a b.jpg',
    );
    expect(
      r2.keyFromPublicUrl('https://cdn.example.com/guest-luggage/t/x.jpg?v=1'),
    ).toBe('guest-luggage/t/x.jpg');
  });

  it('다른 도메인이거나 퍼블릭 URL 설정이 없으면 null', () => {
    expect(
      createR2('https://cdn.example.com').keyFromPublicUrl(
        'https://evil.example.com/a.jpg',
      ),
    ).toBeNull();
    expect(
      createR2().keyFromPublicUrl('https://cdn.example.com/a.jpg'),
    ).toBeNull();
  });
});
