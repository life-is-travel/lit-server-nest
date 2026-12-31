# 손님 ↔ 매장 예약 메시지 API (F-031)

손님은 자기 언어로, 매장은 한국어로 쓰고 읽는다. 규칙은 PRD `docs/README.md`의 F-031, 배경은 [`design.md`](../reservation-messages/design.md)에 있다.

- 응답은 공통 형식(`{ success, data, timestamp }`)으로 감싸며, 아래는 `data`만 적는다.
- `:id`는 예약 그룹의 어느 예약 id든 된다. 같은 대화방이 열린다.

| 메서드 | 경로 | 인증 | 제한 |
|---|---|---|---|
| GET | `/api/guest/reservations/:id/messages?token=&after=` | `chatToken` | IP당 분당 120건 |
| POST | `/api/guest/reservations/:id/messages?token=` | `chatToken` | 대화당 10분 20건 |
| GET | `/api/store/message-threads` | 점주·직원 JWT | — |
| GET | `/api/store/reservations/:id/messages?after=` | 점주·직원 JWT | — |
| POST | `/api/store/reservations/:id/messages` | 점주·직원 JWT | — |

`chatToken`은 비회원 예약 생성(`POST /api/guest/reservations`) 응답의 맨 위에 한 번만 준다.

## 1. 대화 조회

`after` 없이 처음 열 때(일본어 손님):

```json
{
  "thread": { "open": true, "closesAt": null, "storeOpenNow": false, "nextOpenAt": "2027-01-08T02:00:00.000Z" },
  "store": { "name": "매장 이름" },
  "messages": [
    {
      "id": 812,
      "sender": "store",
      "kind": "text",
      "text": "はい、大丈夫です",
      "original": "네, 괜찮아요",
      "translateFailed": false,
      "createdAt": "2027-01-07T09:20:00.000Z"
    }
  ],
  "quickReplies": [{ "code": "late", "text": "少し遅れそうです" }]
}
```

화면이 열린 동안에는 10초마다 `after=<마지막 메시지 id>`로 조회한다. 이때는 `{ thread: { open, closesAt }, messages }`만 온다. 받은 메시지가 50개면 이어서 한 번 더 조회한다.

| 필드 | 설명 |
|---|---|
| `thread.open` | `false`면 읽기만 된다 |
| `thread.closesAt` | 닫히는(닫힌) 시각. 진행 중인 예약이면 `null` |
| `messages[].text` | 보는 사람 언어. 자기가 보낸 글은 쓴 그대로 |
| `messages[].original` | 번역해서 보여준 상대 글의 원문. 번역하지 않았으면 `null` |
| `messages[].translateFailed` | 번역하지 못해 원문을 전달함 |
| `quickReplies` | 지금 보낼 수 있는 빠른 답장. 닫힌 대화는 빈 배열 |

매장 조회에는 다음이 더 있다.

| 필드 | 설명 |
|---|---|
| `customer` | `{ name, locale }` |
| `messages[].translated` | 매장이 보낸 글이 손님에게 보인 번역문 |
| `quickReplies[].label` | 버튼 이름 |
| `quickReplies[].translated` | 손님에게 보일 문장. 한국어 손님이면 `null` |

## 2. 보내기

`{ "text": "..." }`(1~1,000자)와 `{ "quickCode": "ok" }` 중 하나만 보낸다. 응답(201)은 저장된 메시지 하나이며 모양은 `messages[]`와 같다. 번역 때문에 최대 3초쯤 걸릴 수 있다.

| 매장 `quickCode` | 버튼 | 보내는 문장 |
|---|---|---|
| `ok` | 네, 좋아요 | 네, 좋습니다 😊 |
| `take_your_time` | 천천히 오세요 | 네, 괜찮아요. 천천히 오세요 😊 |
| `sorry` | 어려울 것 같아요 | 죄송해요, 그건 어려울 것 같아요 ㅠㅠ |
| `closing_at` | 영업시간 안내 | 오늘은 {time}까지 영업해요. 그 전에 와 주시면 감사하겠습니다 |
| `thanks` | 감사 인사 | 감사합니다. 이따 봬요 😊 |

`closing_at`은 오늘 쉬거나 24시간 영업이면 목록에서 빠진다.

손님 `quickCode`: `late`(조금 늦을 것 같아요), `come_early`(일찍 가도 되나요?), `pick_up_late`(짐을 더 늦게 찾아도 되나요?), `where_entrance`(입구가 어디예요?).

## 3. 답을 기다리는 대화

`GET /api/store/message-threads` — 열려 있고 마지막 메시지를 손님이 보낸 대화를 최근 순으로 준다. 예약 목록 배지는 `GET /api/reservations`의 `needsReply`를 쓴다.

```json
[
  {
    "reservationId": "res_1",
    "customerName": "Yuka",
    "customerLocale": "ja",
    "startTime": "2027-01-07T05:00:00.000Z",
    "lastMessage": "조금 늦을 것 같아요",
    "lastMessageAt": "2027-01-07T04:20:00.000Z"
  }
]
```

## 4. 오류

| HTTP | code | 조건 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | `text`와 `quickCode`가 둘 다 없거나 둘 다 있음 |
| 400 | `MESSAGE_TOO_LONG` | 1,000자 초과 |
| 400 | `QUICK_REPLY_UNAVAILABLE` | 없는 코드이거나 지금 보낼 수 없는 빠른 답장 |
| 404 | `RESERVATION_NOT_FOUND` | 토큰이 틀림, 다른 매장 예약, 대화 토큰이 없는 예약(손님) |
| 409 | `THREAD_CLOSED` | 닫힌 대화에 보내기 |
| 429 | `RATE_LIMIT_EXCEEDED` | 요청 제한 초과 |

## 5. 알림

| 상황 | 알림 |
|---|---|
| 손님 메시지, 영업 중 | 매장 푸시. `data`는 `{ type: 'reservation_message', reservationId, storeId }` |
| 손님 메시지, 영업시간 밖 | 문을 연 뒤 10분 안에 매장마다 푸시 한 번 |
| 매장 답장 | 3분 동안 모아 손님 메일 한 통. 그사이 손님이 봤으면 보내지 않음 |

메일 링크: `https://www.lifeistravel.io[/{locale}]/reservations/{id}/chat?token={chatToken}` (한국어는 로케일 없음)
