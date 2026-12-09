import { LandingRebuildService } from './landing-rebuild.service';

const createService = (url?: string) =>
  new LandingRebuildService({ get: () => url } as never);

describe('LandingRebuildService', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  it('훅 URL이 없으면 호출하지 않는다', async () => {
    await createService(undefined).trigger('store_closed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('훅 URL이 있으면 POST로 재빌드를 요청한다', async () => {
    fetchMock.mockResolvedValue({ ok: true });
    await createService(
      'https://api.vercel.com/v1/integrations/deploy/x',
    ).trigger('store_closed');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.vercel.com/v1/integrations/deploy/x',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('request는 실패해도 예외를 밖으로 던지지 않는다', async () => {
    fetchMock.mockRejectedValue(new Error('network'));
    expect(() =>
      createService('https://hook.example').request('withdrawn'),
    ).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
  });
});
