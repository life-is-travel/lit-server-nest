import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import pinoHttp, { type Options } from 'pino-http';
import { createLoggerParams, maskUrlToken } from './logger.config';

describe('maskUrlToken', () => {
  it('token 값만 가린다', () => {
    expect(maskUrlToken('/a?token=secret&after=3')).toBe(
      '/a?token=[REDACTED]&after=3',
    );
    expect(maskUrlToken('/a?after=3&token=secret')).toBe(
      '/a?after=3&token=[REDACTED]',
    );
    expect(maskUrlToken('/a?after=3')).toBe('/a?after=3');
  });
});

describe('접근 로그', () => {
  it('실제 요청 로그에 링크 토큰이 남지 않는다', async () => {
    const { pinoHttp: options } = createLoggerParams({
      get: (_key: string, fallback?: unknown) => fallback,
      getOrThrow: () => 'info',
    } as never);
    let output = '';
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        output += chunk.toString();
        done();
      },
    });
    const logger = pinoHttp(
      { ...(options as Options), level: 'info', transport: undefined },
      stream,
    );
    const server = createServer((req, res) => {
      logger(req, res);
      res.end('ok');
    }).listen(0);
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      get(
        { port, path: '/x?token=secret-token', headers: { cookie: 'c=1' } },
        (res) => res.resume().on('end', () => setTimeout(resolve, 20)),
      );
    });
    server.close();

    expect(output).toContain('/x?token=[REDACTED]');
    expect(output).not.toContain('secret-token');
    expect(output).not.toContain('c=1');
  });
});
