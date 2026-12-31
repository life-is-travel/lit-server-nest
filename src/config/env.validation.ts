import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(4000),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['mysql'] })
    .required(),

  JWT_ACCESS_TOKEN_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_TOKEN_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TOKEN_EXPIRES_IN: Joi.string().default('1h'),
  JWT_REFRESH_TOKEN_EXPIRES_IN: Joi.string().default('30d'),
  // 점주·직원 앱은 매장 기기에서 계속 로그인 상태를 유지한다(고객·관리자와 분리).
  STORE_REFRESH_TOKEN_EXPIRES_IN: Joi.string().default('365d'),
  // 관리자 토큰은 점주·고객과 다른 시크릿으로 서명한다(상호 위조 방지).
  JWT_ADMIN_ACCESS_TOKEN_SECRET: Joi.string().min(32).required(),
  JWT_ADMIN_REFRESH_TOKEN_SECRET: Joi.string().min(32).required(),

  CORS_ORIGIN: Joi.string().default('http://localhost:3000'),
  SWAGGER_ENABLED: Joi.boolean().default(true),
  SWAGGER_PATH: Joi.string().default('docs'),

  AUTH_RATE_LIMIT_TTL: Joi.number()
    .integer()
    .min(1000)
    .default(15 * 60 * 1000),
  AUTH_RATE_LIMIT_LIMIT: Joi.number().integer().min(1).default(5),

  EMAIL_HOST: Joi.string().default('smtp.gmail.com'),
  EMAIL_PORT: Joi.number().port().default(587),
  EMAIL_SECURE: Joi.boolean().default(false),
  EMAIL_USER: Joi.string().allow('', null).optional(),
  EMAIL_PASSWORD: Joi.string().allow('', null).optional(),
  EMAIL_FROM: Joi.string().default('Life is Travel <contact@lifeistravel.io>'),
  EMAIL_VERIFICATION_CODE_LENGTH: Joi.number()
    .integer()
    .min(4)
    .max(10)
    .default(6),
  EMAIL_VERIFICATION_CODE_EXPIRES_IN: Joi.number()
    .integer()
    .min(30)
    .default(180),
  EMAIL_VERIFICATION_MAX_ATTEMPTS: Joi.number().integer().min(1).default(5),

  FEEDBACK_IP_HASH_SECRET: Joi.string().min(32).required(),

  // 카카오 REST API 키 (https://developers.kakao.com)
  // 주소 검색 및 지오코딩에 사용
  KAKAO_REST_API_KEY: Joi.string().required(),

  // 공공데이터포털 한국천문연구원 특일 정보 API 인증키(선택).
  // 없으면 공휴일 자동 동기화를 건너뛰고 DB에 들어있는 값(시드·수동 추가)만 쓴다.
  DATA_GO_KR_SERVICE_KEY: Joi.string().allow('', null).optional(),

  // 공공데이터포털 국세청 사업자등록 상태조회 API 인증키(Decoding 키).
  // 가입·매장 추가 때 서버가 계속사업자인지 확인한다 — 없으면 가입을 받을 수 없어 필수.
  NTS_SERVICE_KEY: Joi.string().required(),

  // Cloudflare R2 Object Storage
  CF_R2_ACCOUNT_ID: Joi.string().required(),
  CF_R2_BUCKET: Joi.string().required(),
  CF_R2_ACCESS_KEY_ID: Joi.string().required(),
  CF_R2_SECRET_ACCESS_KEY: Joi.string().required(),
  // 버킷 Public Access 활성화 시 설정 (예: https://pub-xxxx.r2.dev)
  CF_R2_PUBLIC_URL: Joi.string().uri().optional(),

  // 점주 액션 링크(HMAC) 서명 비밀키. 미설정 시 owner-actions 엔드포인트 전체 401 잠금.
  OWNER_ACTION_SECRET: Joi.string().min(32).optional(),

  // 고객 이용완료(체크아웃) 알림톡 템플릿. 미설정 시 알림톡 채널 스킵.
  SOLAPI_KAKAO_CHECKOUT_TEMPLATE_ID: Joi.string().optional(),

  // 매장 앱 푸시(FCM) 서비스 계정 JSON의 base64. 미설정 시 푸시 채널 스킵.
  FIREBASE_SERVICE_ACCOUNT_BASE64: Joi.string().allow('').optional(),
  // 매장 정보 자동 번역(F-028). 없으면 번역만 건너뛴다.
  ANTHROPIC_API_KEY: Joi.string().allow('').optional(),
  STORE_TRANSLATION_MODEL: Joi.string().allow('').optional(),
  // 예약 메시지 번역 모델(F-031). 비우면 claude-haiku-5-5. thinking을 끌 수 있는 모델만 쓴다.
  CHAT_TRANSLATION_MODEL: Joi.string().allow('').optional(),
  // 예약 완료 메일의 "매장에 메시지 보내기" 버튼. 랜딩 대화 화면을 배포한 뒤 켠다.
  RESERVATION_CHAT_LINK_ENABLED: Joi.boolean().default(false),
  // 매장 폐점 시 랜딩 재빌드(Vercel Deploy Hook). 없으면 건너뛴다.
  LANDING_DEPLOY_HOOK_URL: Joi.string().allow('').optional(),
});
