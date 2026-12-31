# 관리자 예약 취소 API (F-030)

관리자가 짐을 맡기기 전 예약을 취소한다. 손님 안내는 하지 않으므로 필요하면 [`messages.md`](messages.md)의 `kind=cancel`로 따로 보낸다.

- 인증: `Authorization: Bearer <관리자 access 토큰>` (F-019)
- 제한: IP당 60 req/min

## `POST /api/admin/reservations/:id/cancel`

본문은 없다. 응답(`data`):

```json
{ "id": "res_1", "groupId": "res_1", "status": "cancelled", "cancelledCount": 2 }
```

- 묶음 예약은 어느 행의 번호를 넣어도 전체를 취소한다(부분 취소 없음).
- 배정된 보관함을 풀고, 손님이 취소했을 때와 같은 점주 알림(알림톡·앱 푸시·Discord)을 보낸다.
- 이미 취소·거절된 예약이면 아무것도 바꾸지 않고 `cancelledCount: 0`으로 성공한다. 응답을 못 받았을 때 다시 불러도 된다.

| HTTP | code | 조건 |
|---|---|---|
| 404 | `RESERVATION_NOT_FOUND` | 없는 예약 번호 |
| 409 | `NOT_CANCELLABLE` | 보관 중·완료·노쇼가 하나라도 있음(`details.currentStatus`), 또는 취소하는 사이 상태가 바뀜 |
| 409 | `ALREADY_PAID` | 결제된 예약. 이 API는 환불하지 않는다 |

DB 변경과 새 환경변수는 없다.
