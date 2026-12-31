import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { IncomingMessage, ServerResponse } from 'http';
import { Params } from 'nestjs-pino';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.password',
  'req.body.token',
  'req.query.token',
  'req.body.refreshToken',
  'req.body.accessToken',
  'req.body.code',
  'req.body.storePin',
  'res.headers["set-cookie"]',
];

/** 예약 조회·리뷰·대화 링크의 token은 그 자체로 권한이라 로그에 남기지 않는다. */
export const maskUrlToken = (url: string): string =>
  url.replace(/([?&]token=)[^&]*/gi, '$1[REDACTED]');

const getRequestId = (req: IncomingMessage): string => {
  const incomingRequestId = req.headers['x-request-id'];

  if (Array.isArray(incomingRequestId)) {
    return incomingRequestId[0] ?? randomUUID();
  }

  return incomingRequestId || randomUUID();
};

export const createLoggerParams = (configService: ConfigService): Params => {
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  const logLevel = configService.get<string>(
    'LOG_LEVEL',
    nodeEnv === 'test' ? 'silent' : 'info',
  );
  const isProduction = nodeEnv === 'production';

  return {
    pinoHttp: {
      level: logLevel,
      enabled: logLevel !== 'silent',
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const requestId = getRequestId(req);
        res.setHeader('x-request-id', requestId);
        return requestId;
      },
      serializers: {
        req: (req: { url: string }) => ({ ...req, url: maskUrlToken(req.url) }),
      },
      redact: {
        paths: REDACT_PATHS,
        censor: '[REDACTED]',
      },
      transport: isProduction
        ? undefined
        : {
            target: 'pino-pretty',
            options: {
              colorize: true,
              singleLine: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          },
    },
  };
};
