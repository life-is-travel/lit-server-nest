# 관리자 예약 안내 메시지 API (F-029)

관리자가 예약을 골라 손님에게 문자나 이메일을 보낸다. 예약 안내 전용이며 광고·이벤트에는 쓰지 않는다.

- 인증: `Authorization: Bearer <관리자 access 토큰>` (F-019)
- 제한: IP당 60 req/min
- 응답은 공통 형식(`{ success, data, timestamp }`)으로 감싸며, 아래는 `data`만 적는다.

## 1. `POST /api/admin/messages`

```json
{
  "requestId": "3f0f2c1e-7a55-4a0e-9a51-0b6f1f6f7c11",
  "kind": "cancel",
  "reservationIds": ["res_1", "res_2"],
  "texts": {
    "ko": "[LIT] {name}님, {store} 예약({start})이 취소되었습니다.",
    "en": "[LIT] Hi {name}, your booking at {store} ({start}) has been cancelled."
  },
  "dryRun": false
}
```

| 필드 | 규칙 |
|---|---|
| `requestId` | UUID. 보내기 버튼을 한 번 누를 때 하나를 만들고, 재시도에는 같은 값을 쓴다 |
| `kind` | `custom` · `cancel` · `pickup`. 이메일 제목과 `cancel` 검사에 쓰인다 |
| `reservationIds` | 1~100개, 중복 불가 |
| `texts` | 언어별 900자 이하. 중괄호는 `{name}` `{store}` `{start}` `{end}`만 |
| `dryRun` | `true`면 발송·저장 없이 미리보기 |

```json
{
  "requestId": "3f0f2c1e-7a55-4a0e-9a51-0b6f1f6f7c11",
  "dryRun": false,
  "summary": { "ready": 0, "pending": 0, "accepted": 1, "failed": 0, "skipped": 1 },
  "items": [
    { "reservationId": "res_1", "locale": "ko", "channel": "sms", "text": "[LIT] ...", "status": "accepted", "reason": null },
    { "reservationId": "res_2", "locale": "en", "channel": "email", "text": null, "status": "skipped", "reason": "NOT_CANCELLED" }
  ]
}
```

- 그룹 예약은 한 통만 보내며 `items[].reservationId`는 그룹 번호(대표 예약 번호)다.
- `status`: `ready`(dryRun), `pending`(발송 중이거나 결과를 저장하지 못함), `accepted`(업체 접수 — 수신 확인 아님), `failed`, `skipped`.
- `reason`: `NO_CONTACT` · `NOT_CANCELLED` · `NO_END_TIME` · `SEND_FAILED:<코드>`.

### 채널
| 저장된 연락처 | 채널 |
|---|---|
| `customer_phone`이 010 휴대폰 | 문자(LMS) |
| 010이 아니고 이메일이 있음(`customer_email` → `customer_phone` 순) | 이메일 |
| 둘 다 아님 | `NO_CONTACT` |

한국어 예약 화면은 010 번호만, 외국어 화면은 이메일만 받는다. 해외 번호로는 문자를 보내지 않는다.

### 오류 (한 통도 보내지 않음)
| HTTP | code | 조건 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 형식 오류, 100개 초과, 허용하지 않은 중괄호 |
| 400 | `TEXT_MISSING` | 받는 손님 언어의 문장이 없음(`details.locales`) |
| 404 | `RESERVATION_NOT_FOUND` | 없는 예약 번호(`details.reservationIds`) |
| 409 | `QUIET_HOURS` | 받는 손님이 2명 이상인데 한국 시각 09~21시 밖 |
| 503 | `MESSAGE_CONFIG_MISSING` | 필요한 채널의 환경변수 없음(`details.channels`) |

## 2. `GET /api/admin/messages?reservationId=&page=&limit=`

발송 기록을 최신순으로 돌려준다. `reservationId`를 주면 그 예약이 속한 그룹의 기록만 나온다.
항목은 위 `items`에 `id`, `requestId`, `adminId`, `kind`, `createdAt`이 더해진다. 90일이 지난 기록은 `text`가 `null`이다.

## 3. 배포 순서
1. `prisma/migrations/20261230000000_add_admin_messages/migration.sql`을 운영 DB에 적용
2. 서버 배포
3. `dryRun`으로 확인한 뒤, 우리 연락처로 만든 예약 1건에 실제로 보내 확인

새 환경변수는 없다(`SOLAPI_API_KEY`·`SOLAPI_API_SECRET`·`SOLAPI_SENDER_PHONE`·`EMAIL_*` 재사용).
