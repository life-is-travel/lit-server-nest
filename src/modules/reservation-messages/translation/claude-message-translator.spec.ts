import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { ClaudeMessageTranslator } from './claude-message-translator';

const create = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn(() => ({ messages: { create } })),
}));

const createTranslator = (env: Record<string, string> = {}) =>
  new ClaudeMessageTranslator({
    get: (key: string) => env[key],
  } as never);

const reply = (text: string, stop_reason = 'end_turn') => ({
  stop_reason,
  usage: { input_tokens: 10, output_tokens: 5 },
  content: [{ type: 'text', text }],
});

describe('ClaudeMessageTranslator', () => {
  const env = { ANTHROPIC_API_KEY: 'test-key' };
  let log: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
  });

  it('키가 없으면 꺼져 있고 API를 부르지 않는다', async () => {
    const translator = createTranslator();
    expect(translator.enabled).toBe(false);
    await expect(translator.translate('안녕', 'ja')).rejects.toThrow();
    expect(Anthropic).not.toHaveBeenCalled();
  });

  it('3초 제한·재시도 없음으로, 메시지는 데이터로만 넘긴다', async () => {
    create.mockResolvedValue(reply('{"translation":" はい、大丈夫です "}'));

    await expect(
      createTranslator(env).translate('네, 좋습니다', 'ja'),
    ).resolves.toBe('はい、大丈夫です');

    expect(Anthropic).toHaveBeenCalledWith({
      apiKey: 'test-key',
      timeout: 3_000,
      maxRetries: 0,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'claude-haiku-5-5',
        messages: [
          {
            role: 'user',
            content: JSON.stringify({
              target: 'Japanese',
              message: '네, 좋습니다',
            }),
          },
        ],
      }),
    );
  });

  it('모델은 환경 변수로 바꿀 수 있다', async () => {
    create.mockResolvedValue(reply('{"translation":"ok"}'));
    await createTranslator({
      ...env,
      CHAT_TRANSLATION_MODEL: 'other-model',
    }).translate('네', 'en');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'other-model' }),
    );
  });

  it('로그에 메시지 본문을 남기지 않는다', async () => {
    create.mockResolvedValue(reply('{"translation":"secret-out"}'));
    await createTranslator(env).translate('secret-in', 'en');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });

  it.each([
    ['중간에 끊긴 응답', reply('{"translation":"o"}', 'max_tokens')],
    ['거절된 응답', reply('', 'refusal')],
    ['JSON이 아닌 응답', reply('secret text')],
    ['빈 번역', reply('{"translation":"  "}')],
  ])(
    '%s은 실패로 처리하고 오류에 본문을 넣지 않는다',
    async (_name, response) => {
      create.mockResolvedValue(response);
      const error = await createTranslator(env)
        .translate('네', 'en')
        .catch((err: Error) => err);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('secret');
    },
  );
});
