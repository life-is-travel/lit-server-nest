# PRD — lit-server-nest (Life Is Travel 짐 보관 예약 플랫폼 백엔드)

> 문서 유형: **현행(as-is) 구현 PRD** · 독자: 개발팀/QA(기술 명세 + 회귀 검증 기준)
> 기준 코드: `main` (커밋 `f0618d9`, 2026-10-02)
> 관점: 이미 구현된 동작을 기준으로 작성한다. **Must = 구현 완료 기능**, **수용 기준 = 현재
> 실제 동작(QA 회귀 테스트 기준)**, **이번 버전 제외 범위 = DB·스키마만 존재하고 로직이 없는 영역**.
> 성공 지표의 목표 수치는 `(제안/TBD)`로 표기 — 코드에 없는 제안값임을 의미한다.

`lit-server-nest`는 Express 기반 레거시에서 NestJS로 이관 중인 **여행객 대상 짐 보관(수하물 보관)
예약 SaaS**의 백엔드 API다. 예약·매장·보관함·쿠폰·대시보드 도메인이 동작하며, 결제·알림톡·정산은
DB 스키마만 존재한다. 이 PRD는 현재 구현을 정확히 문서화하여 온보딩·QA·로드맵의 공통 기준을 제공한다.

---

## 1. 프로덕트 개요 (목표, 성공 지표)

### 1.1 한 줄 정의
점주(보관소 운영자)가 짐 보관 슬롯을 등록·운영하고, 고객/비회원이 시간/타입 단위로 짐 보관을
예약·결제·수령하는 **멀티테넌트 예약 플랫폼**.

### 1.2 목표 / 핵심 가치
- **진입 장벽 최소화**: 비회원도 전화번호만으로 예약·조회·취소 가능.
- **멀티타입 동시 예약**: 한 번에 여러 보관 타입(소/중/대 등)을 한 요청으로 예약.
- **점주 실시간 운영**: 예약 승인·체크인·대시보드로 매장 운영을 한 화면에서 처리.
- **클라이언트 호환**: 웹(점주 콘솔) + Flutter 모바일 앱(레거시 snake_case 필드 호환 유지).

### 1.3 사용자(액터)

| 액터 | 인증 | 핵심 권한 |
|------|------|-----------|
| **점주(Store)** | JWT(이메일+비밀번호, 이메일 인증코드) · 알림톡 액션 링크(HMAC 토큰, F-021) | 매장/보관함/설정/PIN, 예약 승인·거절·체크인·체크아웃·노쇼, 쿠폰 정책, 대시보드, 리뷰 답글·통계, 짐 사진 메모 |
| **로그인 고객(Customer)** | JWT(소셜: kakao 구현, naver/apple 스키마만) | 예약 생성·조회·체크아웃, 쿠폰 신청·사용, 프로필/알림 설정 |
| **비회원(Guest)** | 무인증 + 전화번호/토큰 검증, Throttle | 예약 생성·조회·취소, 쿠폰 조회·사용, 짐 사진 등록, 리뷰 작성(리뷰 요청 링크 토큰) |
| **관리자(Admin)** | 관리자 JWT(이메일+비밀번호, 가입 API 없음·CLI로 생성, F-019) | 피드백 조회·응답(F-014), 매장 운영 현황 조회(F-018) |

### 1.4 성공 지표 (제안)

> 아래 목표값은 모두 제안/TBD이며, 사업팀과 합의 후 확정한다. `daily_statistics` 테이블은 코드에서 읽거나
> 쓰지 않으므로 측정 출처가 아니다. 측정 출처가 `reservations` 집계(F-018)인 항목은 관리자 매장 운영 현황
> API로 산출 가능하고, 그 외는 별도 계측이 필요하다.

| 지표 | 정의 | 목표값(제안/TBD) | 측정 출처 |
|------|------|------------------|-----------|
| 비회원→예약 완료 전환율 | 예약 생성 시도 대비 결제·확정 완료 비율 | ≥ 60% (TBD) | 예약 로그/`reservations` |
| 예약 완료율 | `completedCount` / `reservationCount`(그룹 단위, F-018 `completionRate`) | ≥ 85% (TBD) | `reservations` 집계(F-018) |
| 평균 점주 승인 소요시간 | `pending`→`confirmed` 평균 경과시간 | ≤ 10분 (TBD) | `reservations` 타임스탬프 |
| 매장당 일 예약 수 | 활성 매장 1곳의 일 평균 예약 건수 | ≥ 5건 (TBD) | `reservations` 집계(F-018 `timeseries`) |
| 보관함 점유율 | 활성 보관함 대비 사용 중 비율 | ≥ 40% (TBD) | `storages.status` 집계(F-012) |
| 멀티타입 예약 비중 | 2개 이상 타입 그룹 예약 / 전체 예약 그룹 | ≥ 15% (TBD) | `reservation_group_id` 집계 |
| 예약 취소율 | (`cancelledCount`+`rejectedCount`) / `reservationCount`(F-018 `cancellationRate`) | ≤ 10% (TBD) | `reservations` 집계(F-018) |
| 노쇼율 | `noShowCount` / (`completedCount`+`noShowCount`)(F-018 `noShowRate`) | ≤ 5% (TBD) | `reservations` 집계(F-018) |

---

## 2. 기능 목록 (MoSCoW)

ID는 `F-001`부터 부여. 아래 기능은 모두 **구현 완료** 상태다(미구현 로드맵은 §5 참조).
MoSCoW 우선순위는 제품 핵심성을 기준으로 한 분류다.

| ID | 기능명 | 도메인 / 경로 | MoSCoW | 상태 |
|----|--------|---------------|--------|------|
| F-001 | 점주 인증 | `api/auth` | Must | 구현완료 |
| F-002 | 고객 소셜 인증 | `api/customer/auth` | Must | 구현완료 |
| F-003 | 매장 프로필·영업상태·설정·PIN | `api/store` | Must | 구현완료 |
| F-004 | 보관함 관리 | `api/storages` | Must | 구현완료 |
| F-005 | 고객용 매장 조회·검색 | `api/customer/stores` | Must | 구현완료 |
| F-006 | 비회원 예약 | `api/guest/reservations` | Must | 구현완료 |
| F-007 | 고객 예약 | `api/customer/reservations` | Must | 구현완료 |
| F-008 | 점주 예약 운영(승인/거절/체크인/상태) | `api/reservations` | Must | 구현완료 |
| F-009 | 멀티타입 예약(그룹 분리 + `reservation_group_id`) | 예약 전 도메인 | Must | 구현완료(최신 `e05d32e`) |
| F-010 | 예약 가격 계산(누진·06:00 KST 경계) | `reservation-pricing` | Must | 구현완료 |
| F-011 | 쿠폰 정책·발급·사용 | `*/coupons` | Should | 구현완료 |
| F-012 | 운영 대시보드 | `api/dashboard` | Should | 구현완료 |
| F-013 | 주소 검색/지오코딩 | `api/addresses` | Should | 구현완료 |
| F-014 | 피드백 | `*/feedbacks` | Could | 구현완료 |
| F-015 | 헬스체크 | `health` | Could | 구현완료 |
| F-016 | QR 토큰 기반 체크인/체크아웃 | `api/reservations` | Must | 구현완료(비활성) |
| F-017 | 노쇼 처리 | `api/reservations`, `api/owner-actions` | Must | 구현완료(PR #90) |
| F-018 | 관리자 매장 운영 현황 조회 | `api/admin/stores` | Should | 구현완료(PR #98~#101) |
| F-019 | 관리자 인증·계정 | `api/admin/auth` | Must | 구현완료(PR #96) |
| F-020 | 예약 알림 발송(알림톡·SMS·Discord·이메일) | `notifications`(라우트 없음) | Must | 구현완료 |
| F-021 | 점주 알림톡 액션 링크(요약·체크인·체크아웃·노쇼) | `api/owner-actions/reservations` | Must | 구현완료 |
| F-022 | 리뷰(비회원 작성·점주 답글·통계) | `api/guest/reviews`, `api/reviews` | Should | 구현완료 |
| F-023 | 사진 업로드(R2 프리사인)·짐 사진 | `*/uploads/presign`, `api/guest/reservations/*luggage-photos` | Should | 구현완료 |
| F-024 | 직원 계정(초대코드)·직원 권한 | `api/store/staff`, `api/auth/staff/*` | Should | 구현예정 |
| F-025 | 매장 앱 푸시 알림(새 예약·취소) | `api/store/push-devices` | Must | 구현완료 |
| F-026 | 점주 계정 1개로 여러 매장(다매장)·매장 폐점 | `api/auth/login`, `api/auth/stores*`, `api/auth/store-closure` | Must | 구현완료 |
| F-027 | 테스트 매장(내부 테스트·앱 심사용) 고객 목록 제외 | `api/customer/stores` | Must | 구현완료 |
| F-028 | 매장 정보 자동 번역(영·일·중) | `api/customer/stores`, 서버 스케줄러 | Must | 구현완료 |
| F-029 | 관리자 예약 안내 메시지 발송 | `api/admin/messages` | Should | 구현완료(마이그레이션 적용 필요) |
| F-030 | 관리자 예약 취소 | `api/admin/reservations/:id/cancel` | Should | 구현완료 |
| F-031 | 손님 ↔ 매장 예약 메시지(자동 번역) | `api/guest/reservations/:id/messages`, `api/store/*messages`, `api/store/message-threads` | Should | 구현완료(마이그레이션 적용 필요) |

---

## 3. 기능별 유저 스토리 + 수용 기준

> 수용 기준은 모두 `✅` 형식의 QA 검증 문장이다. 각 문장은 통과/실패를 단독으로 판정할 수 있어야 한다.

### F-001 점주 인증 (`api/auth`)
**유저 스토리**: 점주로서 매장을 운영하기 위해 이메일로 가입·로그인하고 토큰을 발급받는다.

- ✅ 인증코드 발송 요청은 1분에 1회로 제한된다(초과 시 거절).
- ✅ 인증코드는 6자리, 유효기간 180초이며 최대 5회 검증 시도 후 만료된다.
- ✅ 이메일 인증을 통과해야만 `register`로 점주 계정을 생성할 수 있다.
- ✅ 로그인 성공 시 access 토큰(1시간)과 refresh 토큰을 발급한다. 점주·직원(F-024) refresh 토큰 유효기간은 `STORE_REFRESH_TOKEN_EXPIRES_IN`(기본 `365d`)을 따르며, 고객 refresh 토큰은 기존 `JWT_REFRESH_TOKEN_EXPIRES_IN`을 그대로 쓴다.
- ✅ `POST /api/auth/refresh`는 기본적으로 refresh 토큰을 회전하지 않는다. 같은 refresh 토큰으로 여러 번(동시 요청 포함) 갱신할 수 있으며, DB에 저장된 토큰이 삭제되면 즉시 갱신이 거부된다.
- ✅ (쓰는 동안 로그인 유지) 요청에 `rotate: true`를 보내면 점주·직원 refresh 토큰을 새로 발급해 응답 `refreshToken`으로 준다. 새 토큰은 `STORE_REFRESH_TOKEN_EXPIRES_IN`(기본 365일)부터 다시 센다. 이전 토큰은 바로 지우지 않고 **5분** 더 받아준다(응답 유실·동시 요청 대비). 이때 이 매장의 만료된 refresh 토큰 행도 정리한다. `rotate`를 안 보내는 예전 앱은 그대로 동작한다. refresh 토큰에는 `jti`(무작위)를 넣어 같은 초에 발급해도 겹치지 않는다.
- ✅ 점주 access 토큰 페이로드는 `{ storeId, email, type, role: 'owner' }`다. `role`이 없는 토큰(이 변경 이전 발급분)은 점주로 간주한다.
- ✅ 인증 API는 15분 동안 5회를 초과하면 레이트리밋으로 차단된다(`AUTH_RATE_LIMIT_*`). 단 점주 로그인(`POST /api/auth/login`)은 같은 이메일로 **1분 10회**까지 받는다. 성공한 로그인도 횟수에 들어가므로 15분 5회면 로그아웃·재로그인·계정 전환만으로 막혔다. 비밀번호 대입은 아래 5회 실패 10분 잠금이 막는다.
- ✅ 비밀번호는 평문이 아닌 bcryptjs 해시로 저장된다.
- ✅ 인증된 점주는 `PATCH /api/auth/password`로 현재 비밀번호를 확인받은 뒤 새 비밀번호(최소 8자)로 변경할 수 있다. 현재 비밀번호가 일치하지 않으면 거절된다.
- ✅ 비밀번호 변경에 성공하면 해당 점주의 기존 refresh 토큰(세션)은 모두 무효화된다. 직원(F-024) 세션에는 영향이 없다.
- ✅ 로그인(`login`)에 성공하면 매장의 `last_login_at`이 현재 시각으로 갱신되고, 실패 카운트(`login_count`)와 잠금(`login_locked_until`)이 초기화된다.
- ✅ 로그인 비밀번호를 5회 연속 틀리면 계정이 10분간 잠기고(`login_count`/`login_locked_until`), 잠금 해제 시각 전까지는 비밀번호가 맞아도 로그인이 거부된다(PIN 잠금과 동일 정책).

**회원탈퇴 유저 스토리**: 점주로서 서비스를 더 쓰지 않을 때, 앱에서 직접 계정과 개인정보를 삭제하고 매장을 고객 앱에서 내린다(스토어 계정 삭제 정책 대응).

- ✅ `POST /api/auth/withdraw`(점주 JWT 필수, 본문 `{ password }`)로 탈퇴한다. 인증 API와 같은 레이트리밋(15분 5회)이 적용된다.
- ✅ 비밀번호가 일치하지 않으면 401 `INVALID_CURRENT_PASSWORD`로 거절하며 어떤 데이터도 바뀌지 않는다. 점주가 존재하지 않거나 이미 탈퇴했으면 404 `STORE_NOT_FOUND`다.
- ✅ 진행 중 예약(`pending`·`pending_approval`·`confirmed`·`in_progress`)이 1건이라도 있으면 409 `ACTIVE_RESERVATIONS_EXIST`(`details.count` = 해당 예약 행 수)로 거절하며 어떤 데이터도 바뀌지 않는다.
- ✅ 성공하면 한 트랜잭션에서 다음을 처리한다. **삭제**: refresh 토큰 전체, 정산 계좌(`store_settlement_accounts`), 매장 설정·운영시간(`store_settings`, `store_operating_hours`), 점주 알림(`notifications`). **익명화**(`stores` 행은 유지): `email`→`withdrawn_<id>@withdrawn.invalid`, `password_hash`→로그인이 불가능한 무작위 해시, `business_name`→`폐점한 매장`, 그 밖의 개인·사업자·위치 정보(PIN·전화번호들·SMS 수신·사업자번호·대표자명·주소·좌표·소개·프로필 이미지·slug)는 비우고, `closed_at`에 탈퇴 시각을 기록한다. **보존**: 예약·결제·정산서·통계·리뷰·보관함(거래기록 보관 의무 대상 및 고객 데이터).
- ✅ 탈퇴 시 같은 트랜잭션에서 그 매장의 직원(F-024)을 모두 해제하고, 이미 해제된 직원까지 포함해 이름을 `탈퇴한 직원`으로 익명화하며, 미사용 초대코드를 폐기하며, 직원 refresh 토큰도 삭제된다(refresh 토큰 전체 삭제에 포함).
- ✅ 탈퇴 후 이전 이메일·사업자번호로 **새로 가입**할 수 있다. 이전 계정으로는 로그인·토큰 갱신이 불가능하다. 이미 발급된 access 토큰은 만료(1시간)까지 서명상 유효하지만 refresh 토큰이 없어 연장되지 않는다.

### F-002 고객 소셜 인증 (`api/customer/auth`)
**유저 스토리**: 고객으로서 빠르게 시작하기 위해 카카오 소셜 로그인으로 가입·로그인한다.

- ✅ `social-login` 시 kakao 토큰을 검증하고, 최초 로그인이면 계정을 자동 생성한다.
- ✅ 탈퇴한 사용자가 동일 소셜로 재로그인하면 재가입이 가능하다.
- ✅ `signup`으로 추가 정보를 입력하면 프로필에 반영된다.
- ✅ 고객 토큰 페이로드는 `{ customerId, role: 'customer', provider?, type }`를 포함한다.
- ✅ `me` 조회·수정, `notification-settings` 조회·수정이 인증 고객에 한해 동작한다.
- ✅ `withdraw` 호출 시 계정이 탈퇴 처리된다.
- ✅ 소셜 로그인 API는 분당 10회를 초과하면 차단된다.
- ✅ naver/apple은 스키마만 존재하며 실제 로그인은 동작하지 않는다.

### F-003 매장 프로필·영업상태·설정·PIN (`api/store`, 점주)
**유저 스토리**: 점주로서 매장을 노출·운영하기 위해 프로필·영업상태·요금/수용량 설정·PIN을 관리한다.

- ✅ 프로필 조회/수정, 영업 상태(open/close/status) 조회/수정이 동작한다.
- ✅ 설정(`settings`)에 보관함 타입별 요금/수용량/활성화 플래그와 알림 on/off 플래그가 포함된다.
- ✅ 전화번호는 `phone_number`(점주 개인) / `store_phone_number`(고객 노출) / `notification_phone`(알림톡 수신) 3종으로 분리 저장된다.
- ✅ 고객 노출 API에는 `store_phone_number`만 노출되며 점주 개인 `phone_number`는 노출되지 않는다.
- ✅ 설정의 `operationSettings.specialHours`로 **특정 날짜만 다른 영업시간**을 저장한다. 형식은 `[{ date: 'YYYY-MM-DD', openTime: 'HH:mm', closeTime: 'HH:mm' }]`이고 최대 30개다. 마감 `00:00`은 그날 24시를 뜻한다.
- ✅ 같은 날짜가 두 번 있거나 마감이 오픈보다 늦지 않으면 400으로 거절한다. 오늘(KST) 이전 날짜는 저장할 때 버리고, 나머지는 날짜순으로 저장한다. 조회 응답에도 지난 날짜는 넣지 않는다.
- ✅ `specialHours`를 안 보내면 기존 값을 유지하고(예전 앱 호환), 빈 배열을 보내면 모두 지운다.
- ✅ 그날의 영업시간은 임시 휴무(`holidayStartDate~holidayEndDate`) > `specialHours` > 공휴일(`publicHoliday`) > 요일별 순서로 적용한다. 서버는 값을 내려주고 적용은 클라이언트(랜딩·매장 앱)가 한다. 예약 생성 API는 지금처럼 영업시간을 검사하지 않는다.
- ✅ PIN 설정·검증이 동작하고, PIN 검증은 분당 5회로 제한된다.
- ✅ PIN 검증을 5회 연속 실패하면 잠금되고(`store_pin_failed_count`/`store_pin_locked_until`), 잠금 해제 시각까지 검증이 거부된다.

### F-004 보관함 관리 (`api/storages`, 점주)
**유저 스토리**: 점주로서 재고를 관리하기 위해 보관함을 등록·조회·수정·폐기한다.

- ✅ 목록은 `type`/`status` 필터로 조회된다.
- ✅ 보관함 타입은 `s/m/l/xl/special/refrigeration` 중 하나만 허용된다.
- ✅ 보관함 상태는 `available/occupied/maintenance` 중 하나다. `occupied`는 **지금 짐이 들어 있음**(체크인~체크아웃)만 뜻하며 미래 예약 배정과는 무관하다. 예약 배정 가능 여부는 상태가 아니라 시간 겹침으로 판단한다(아래 「보관함 배정 규칙」).
- ✅ **보관함 배정 규칙**(F-006·F-007·F-008 공통): 예약에 보관함을 붙일 때는 같은 매장·같은 배정 규격이고 `maintenance`가 아니며, 그 예약 시간대와 겹치는 활성 예약(`pending/pending_approval/confirmed/in_progress`)이 없는 보관함 중 번호순 첫 번째를 고른다. 배정해도 보관함 상태는 바꾸지 않는다. 고를 보관함이 없으면 보관함 없이(`storage_id = NULL`) 예약을 확정한다 — 판매 가능 여부는 이미 수용량(`*_max_capacity`) 검사가 판단했으므로 보관함 번호 때문에 예약을 막지 않는다.
- ✅ 체크인(F-008 `in_progress` 전이·F-016·F-021)하면 배정된 보관함을 `occupied`로, 체크아웃·노쇼·취소·자동 완료하면 `available`로 되돌린다. 배정된 보관함이 없으면 상태 변경을 건너뛴다.
- ✅ `(store_id, number)` 조합은 유니크하며 중복 등록 시 거부된다.
- ✅ 삭제 요청은 물리 삭제가 아니라 `maintenance` 상태 전환으로 처리된다.

### F-005 고객용 매장 조회·검색 (`api/customer/stores`)
**유저 스토리**: 고객으로서 근처 보관소를 찾기 위해 키워드/위치로 매장을 검색하고 상세를 본다.

- ✅ 목록은 키워드 검색과 위치 검색(`lat`/`lng`/`range`)을 지원한다.
- ✅ 노출 필드는 고객 안전 정보로 축약되며 `store_phone_number`만 포함하고 점주 `phone_number`는 포함하지 않는다.
- ✅ 상세 조회가 동작한다.
- ✅ `operatingHours.specialHours`에 특정 날짜 영업시간(F-003)이 그대로 내려간다. 없으면 `null`이다.
- ✅ 탈퇴한 매장(`closed_at` 있음, F-001)은 목록·상세 모두에서 제외된다(상세는 404 `NOT_FOUND`).

### F-006 비회원 예약 (`api/guest/reservations`)
**유저 스토리**: 비회원으로서 가입 없이 예약하기 위해 전화번호로 예약을 생성·조회·취소한다.

- ✅ 예약 생성은 단일 타입과 멀티타입(F-009) 입력을 모두 지원한다.
- ✅ 예약 생성 시 그룹의 각 타입 행은 즉시 자동 승인되어 **항상** `confirmed`로 전환되고, 「보관함 배정 규칙」(F-004)으로 보관함이 붙는다. 붙일 보관함이 없어도 `pending`으로 남기지 않는다.
- ✅ `availability`는 시간대별·타입별 가용 수량을 반환한다.
- ✅ 목록은 `?phoneNumber=`로, 상세는 `?token=`(접근 토큰)으로 조회된다.
- ✅ 예약 생성 응답은 `{ reservation, storeName, chatToken }`이다. `chatToken`은 매장과의 대화(F-031)를 여는 값이며 목록·상세 조회 응답에는 없다.
- ✅ `/:id/cancel` 취소는 전화번호 검증을 통과해야 동작한다.
- ✅ `cleanup`은 미결제 상태로 30분(TTL) 경과한 비회원 예약을 정리한다. 자동 승인되어 `confirmed`가 된 미결제 예약도 대상이며, 취소 시 점유 중이던 보관함을 반납한다.
- ✅ 비회원 예약 API는 기본 분당 10회, cleanup 3회, availability/상세 30회로 제한된다.
- ✅ 탈퇴한 매장(F-001)에는 예약을 만들 수 없다(비회원·고객 모두 404 `STORE_NOT_FOUND`).

### F-007 고객 예약 (`api/customer/reservations`)
**유저 스토리**: 로그인 고객으로서 내 예약을 관리하기 위해 예약을 생성·조회·체크아웃한다.

- ✅ 예약 생성, 목록(페이지네이션), 상세 조회가 인증 고객에 한해 동작한다.
- ✅ 예약 생성 시 별도 점주 승인 없이 즉시 자동 승인되어 **항상** `confirmed`로 생성되고, 「보관함 배정 규칙」(F-004)으로 보관함이 붙는다. 붙일 보관함이 없어도 `pending`으로 남기지 않는다.
- ✅ `/:id/checkout`으로 짐 수령(체크아웃) 처리를 한다.
- ✅ 각 예약 행에는 `groupId`가 포함된다(멀티타입은 N건 개별 노출).

### F-008 점주 예약 운영 (`api/reservations`, 점주)
**유저 스토리**: 점주로서 예약을 처리하기 위해 승인·거절·취소·상태변경·체크인을 한다.

- ✅ 목록은 `status`/`date` 필터로 조회된다. 각 항목의 `needsReply`는 손님 메시지가 매장의 답을 기다리는지다(F-031).
- ✅ 점주가 생성한 예약(`POST /api/reservations`)도 생성 즉시 **항상** `confirmed`가 되며 보관함은 「보관함 배정 규칙」(F-004)을 따른다.
- ✅ `/approve`는 호환용으로 남는다(새 흐름에서 `pending`이 생기지 않음). 기존 `pending` 예약을 승인하면 같은 배정 규칙으로 보관함을 붙이고, 붙일 보관함이 없어도 `confirmed`로 승인한다.
- ✅ `/reject` 거절, `/cancel` 취소, `/status` 상태 수정이 동작한다.
- ✅ `/checkin` 체크인 시 짐 사진 업로드가 가능하다. `/checkin`이나 `/status`로 `in_progress`가 되면 배정된 보관함을 `occupied`로 바꾼다(F-004).
- ✅ 예약 상태는 `pending → confirmed → in_progress → completed`로 전이하며, 분기 상태는 `rejected`(점주 거절)·`cancelled`(취소)·`no_show`(노쇼: `pending/pending_approval/confirmed`에서 보관 시작 시각 경과 후에만 전이, 상세는 F-017)다.
- ✅ 결제 상태는 `pending / paid / refunded` 중 하나다.
- ✅ `pending_approval` 상태는 호환용으로만 존재하며 실제 흐름에서 생성되지 않는다. 단, 노쇼 전이(F-017)의 선행 상태로는 허용된다.

### F-009 멀티타입 예약 (그룹 분리 + `reservation_group_id`)
**유저 스토리**: 손님으로서 한 번에 여러 보관 타입을 맡기기 위해 한 요청으로 여러 타입을 예약한다.

- ✅ 입력은 단일(`storageType`+`bagCount`) 또는 멀티(`items: [{ storageType, bagCount }]`)를 지원하며, `items` 제공 시 단일 필드는 무시된다.
- ✅ 멀티타입 요청 시 타입별로 `reservations` 행이 분리 생성되고 동일 `reservation_group_id`로 묶인다.
- ✅ 대표 예약은 `id === reservation_group_id`이며, 멤버 예약의 `reservation_group_id`는 대표를 가리킨다.
- ✅ 기존 `reservation_group_id`가 NULL인 행은 자기 자신이 대표인 1건 그룹으로 간주된다.
- ✅ 한 타입이라도 수용량이 부족하면 전체 예약이 CONFLICT로 실패한다(부분 생성 없음, 원자성).
- ✅ 결제는 그룹당 1건이며 대표 예약에만 `payment_id`가 연결되고 멤버는 NULL이다.
- ✅ 비회원 목록·상세는 그룹을 1건으로 머지하여 `groupId`, 합산 `totalAmount`/`bagCount`, `items[]`로 노출한다.
- ✅ 점주·고객 API는 그룹 멤버를 N건 개별 노출하되 각 행에 `groupId`를 포함한다.
- ✅ 접근 토큰(`qr_code`)과 생성 알림 이메일은 그룹이 공유한다.
- ✅ 취소는 그룹 전체 일괄 취소만 허용되며(부분 취소 불가) 응답에 `cancelledCount`를 반환한다.

### F-010 예약 가격 계산 (`reservation-pricing.service`)
**유저 스토리**: 시스템으로서 정확히 과금하기 위해 누진 모델로 타입별 금액을 합산한다.

- ✅ 가격은 일수 기반 누진 모델로 KST 기준 계산된다.
- ✅ 과금 기준일 경계는 자정이 아니라 오전 06:00 KST이며, 심야 마감 매장이 자정을 넘겨도 같은 영업일 요금으로 계산된다.
- ✅ 멀티타입 예약의 총액은 각 타입 금액의 합산이다.

### F-011 쿠폰 정책·발급·사용 (`api/store/coupons/policies`, `api/customer/coupons`, `api/guest/coupons`)
**유저 스토리**: 점주로서 재방문을 유도하기 위해 쿠폰 정책을 만들고, 고객/비회원이 쿠폰을 신청·사용한다.

- ✅ 정책 유형은 `payment_discount`(결제 할인)와 `store_benefit`(매장 특전)을 지원한다.
- ✅ 자동 발급 트리거는 `manual_claim`/`signup`/`checkin_completed`를 지원한다.
- ✅ 쿠폰 유효기간 기본값은 7일이다.
- ✅ 점주는 정책 CRUD를 수행한다.
- ✅ 고객은 신청(`claim`), 목록/통계/상세, 사용(`redeem`, storePin 필요)과 Express 호환 `use`를 수행한다.
- ✅ 비회원은 전화번호 기반으로 쿠폰을 조회·사용한다.

### F-012 운영 대시보드 (`api/dashboard`, 점주)
**유저 스토리**: 점주로서 운영 현황을 파악하기 위해 요약·기간 통계·실시간 수치를 본다.

- ✅ `summary`(Express 호환), `stats`(`period=daily|weekly|monthly|yearly`, 기본 `monthly`), `realtime`(오늘 수치)가 조회된다.
- ✅ 집계는 `reservations`·`storages`·`reviews`를 실시간으로 집계한다. 매출은 `payment_status = paid`인 예약 행의 `total_amount` 합(`created_at` 기준, 예약 `status` 무관)이고, 예약 건수는 상태별 **행** 수(멀티타입은 타입별 행이 각각 1건)다.
- ✅ `daily_statistics` 테이블은 읽기·쓰기 모두 하지 않는다.
- ✅ `stats`의 `reservations.total`에는 `no_show` 행이 포함되지만 별도 필드로 노출되지는 않는다(노쇼 수치는 F-018에서 제공).

### F-013 주소 검색/지오코딩 (`api/addresses`)
**유저 스토리**: 사용자로서 매장 위치를 입력하기 위해 주소를 검색하고 좌표를 얻는다.

- ✅ VWorld API(`VWORLD_API_KEY`) 기반으로 주소 검색/지오코딩이 동작한다.

### F-014 피드백 (`api/feedbacks`, `api/customer/feedbacks`, `api/admin/feedbacks`)
**유저 스토리**: 사용자로서 의견을 전달하고, 관리자로서 피드백에 응답한다.

- ✅ 카테고리는 `feature/issue/praise/other`, 상태는 `reviewing/inProgress/shipped/rejected`다.
- ✅ 익명 IP는 `FEEDBACK_IP_HASH_SECRET`로 해시되어 저장된다(평문 미저장).
- ✅ 관리자 피드백 조회·응답은 관리자 JWT(`Authorization: Bearer`, `AdminAuthGuard`, F-019)로만 가능하며 관리자 API 레이트리밋(60 req/min)이 적용된다.
- ✅ 과거의 정적 토큰 `X-Admin-Token`·`ADMIN_FEEDBACK_TOKEN`·`AdminFeedbackTokenGuard`는 제거되었다.

### F-015 헬스체크 (`health`)
**유저 스토리**: 운영자로서 서비스 가용성을 확인하기 위해 헬스 엔드포인트를 호출한다.

- ✅ `GET /health`는 DB 연결 상태를 포함한 점검 결과를 반환한다.

### F-016 QR 토큰 기반 체크인/체크아웃 (`api/reservations`, 점주)
**유저 스토리**: 점주로서 고객의 QR 코드를 스캔하여 빠르게 체크인·체크아웃을 처리한다.

> ⚠️ **현재 비활성**: 매장 앱(lit-store) 미배포로 컨트롤러 엔드포인트가 주석 처리되어 있음. 앱 배포 시 주석 해제로 즉시 활성화 가능.

- ✅ QR 이미지는 앱 프론트엔드에서 생성하며, 예약의 `qr_code` 필드값(토큰)을 인코딩한다.
- ✅ `POST /checkin-by-token` — 토큰으로 예약 조회 후 `in_progress`로 전이하고 배정된 보관함을 `occupied`로 바꾼다(F-004). 짐 사진(`photoUrls[]`)을 함께 업로드할 수 있다.
- ✅ 체크인 성공 시 `checkin_completed` 트리거 쿠폰 자동 발급이 실행되며, 발급 실패는 체크인을 롤백하지 않는다.
- ✅ `POST /checkout-by-token` — 토큰으로 예약 조회 후 `completed`로 전이하고 보관함을 해제한다.
- ✅ 체크아웃 응답에는 고객의 미사용 쿠폰 존재 여부(`hasUnusedCoupon`)가 포함된다.
- ✅ 토큰 미제공 → 401, 해당 매장에서 예약 미발견 → 404.
- ✅ (QR 없이 수동 입력) `GET /api/reservations/by-code/:code` — 손님 화면의 6자리 예약번호(예약 id 끝 6자리, 대소문자 무시, landing·lit-store `displayCode`와 같은 규칙)로 **이 매장의** 예약을 찾는다. 이 엔드포인트는 F-016 비활성과 무관하게 항상 켜져 있다.
  - 같은 매장에서 번호가 겹치면 진행 중(`pending`·`pending_approval`·`confirmed`·`in_progress`) 예약을 우선하고, 진행 중 예약끼리 겹치면 409 `RESERVATION_CODE_AMBIGUOUS`(`details.count`).
  - 형식이 영문·숫자 6자리가 아니면 400 `INVALID_RESERVATION_CODE`, 없거나 다른 매장 예약이면 404 `RESERVATION_NOT_FOUND`.

### F-017 노쇼 처리 (`api/reservations`, `api/owner-actions`, 점주)
**유저 스토리**: 점주로서 오지 않은 손님의 예약을 정리하기 위해 예약을 노쇼 처리한다.

- ✅ 진입점은 `PUT /api/reservations/:id/no-show`(점주 JWT, 매장 소유권 검증)와 `POST /api/owner-actions/reservations/:id/no-show`(알림톡 점주 링크, HMAC 토큰 `?t=`) 두 개이며, 두 경로는 동일한 `ReservationNoShowService`를 공유한다.
- ✅ `pending`·`pending_approval`·`confirmed` 상태에서만 전이되며 그 외 상태 → 409 `INVALID_TRANSITION`.
- ✅ 대표 예약의 `start_time`이 아직 지나지 않았으면 → 409 `TOO_EARLY_FOR_NO_SHOW`.
- ✅ 그룹 멤버 전체가 한 트랜잭션에서 일괄 `no_show`로 전이되고(compare-and-swap, 경합으로 일부만 갱신되면 전체 거부), 각 멤버의 보관함은 `available`로 반납된다.
- ✅ 응답은 점주 API `{ id, status }`, owner-actions `{ id, status, updatedCount }`다.
- ✅ `no_show`는 종결 상태이며 `payment_status`는 변경하지 않는다. 별도 노쇼 시각 컬럼은 없고 `updated_at`만 갱신된다.
- ✅ 점주 JWT 경로에서 다른 매장의 예약을 지정하면 → 404 `RESERVATION_NOT_FOUND`.
- ✅ owner-actions 요약의 `canMarkNoShow`는 위 전이 허용 조건(허용 상태 + `start_time` 경과)과 같은 규칙으로 계산된다.

### F-018 관리자 매장 운영 현황 조회 (`api/admin/stores`, 관리자)
**유저 스토리**: 플랫폼 관리자로서 어느 매장에 예약이 몰리고 어느 매장이 비는지 한눈에 파악하기 위해, 기간별 매출·예약·노쇼 지표를 매장 단위와 플랫폼 전체 단위로 조회하고 일/주/월 추이와 로케일 분포를 본다.

> 📄 **API 명세**(요청/응답 JSON, 지표 SQL 술어, 구현 가이드, 병렬 작업 단위): [`docs/api/admin/store-operations.md`](api/admin/store-operations.md)
> 상태: **구현완료** — 뼈대 #98, 목록/요약 #99, 추이 #100, 예약 목록 #101. 인증은 F-019(관리자 인증·계정)에 의존한다.

**인증·공통**
- ✅ 모든 엔드포인트는 `Authorization: Bearer <관리자 access 토큰>`을 `AdminAuthGuard`(F-019)로 검증한다. 헤더 누락 → 401 `AUTHENTICATION_REQUIRED`, 토큰 불량·만료 → 401 `TOKEN_INVALID`, 관리자 미존재 → 401 `ADMIN_NOT_FOUND`, 비활성 관리자 → 401 `ADMIN_INACTIVE`. 점주·고객 토큰은 시크릿이 달라 거부된다.
- ✅ 관리자 API(`api/admin/*`)는 IP당 60 req/min으로 제한되며 초과 시 429 `RATE_LIMIT_EXCEEDED`.
- ✅ 기간은 `from`/`to`(`YYYY-MM-DD`, KST 일자)이고 기본값은 `to`=오늘, `from`=`to`−29일(30일 창). `from > to` → 400 `INVALID_DATE_RANGE`, 366일 초과 → 400 `DATE_RANGE_TOO_LARGE`, 달력에 없는 날짜 → 400 `INVALID_DATE`, 형식 불량 → 400 `VALIDATION_ERROR`(기존 `getKstDateRange` 재사용).
- ✅ 존재하지 않는 `storeId` → 404 `STORE_NOT_FOUND`.

**엔드포인트**
- ✅ `GET /api/admin/stores` — 매장별 지표 목록. 쿼리 `search`(`business_name` 부분일치, ≤100자)·`hasCompletedSetup`(`true|false`)·`sortBy`·`sortOrder`(기본 `desc`)·`page`(기본 1)·`limit`(기본 20, 최대 100). 응답은 `{ items: [{ storeId, businessName, email, businessType, hasCompletedSetup, storeStatus, createdAt, lastLoginAt, metrics }], page, limit, total, meta: { range: { from, to }, totals, activeStoreCount, localeBreakdown } }`다.
- ✅ 기간 내 예약이 0건인 매장도 목록에 포함되며 지표는 0, 비율은 `null`이다.
- ✅ `sortBy`는 `reservationRevenue`(기본)·`paymentRevenue`·`reservationCount`·`noShowCount`·`noShowRate`·`cancellationRate`·`completionRate`·`businessName`·`createdAt`를 지원한다. 비율 `null`은 정렬 방향과 무관하게 항상 마지막이고, 동률은 `businessName asc, storeId asc`로 고정된다.
- ✅ `meta.totals`는 필터(`search`/`hasCompletedSetup`) 적용 후 **전체 매장**의 합계이며(현재 페이지 합이 아님) 비율은 합산 분자/분모로 재계산한다.
- ✅ `meta.activeStoreCount`는 필터 적용 후 매장 중 기간 내 `reservationCount ≥ 1`인 매장 수다. `total − activeStoreCount`가 예약이 없는 매장 수이므로, 관리자는 `sortBy=reservationCount&sortOrder=asc`와 함께 예약이 적거나 없는 매장을 찾을 수 있다.
- ✅ `meta.localeBreakdown`은 필터 적용 후 전체 매장의 예약 건수를 `reservations.locale`(`ko`/`en`/`ja`/`zh` 등 저장된 값 그대로)별로 센 `[{ locale, reservationCount }]`이다. 건수는 그룹 단위(대표 행의 locale)이며 `reservationCount desc, locale asc`로 정렬하고, 예약이 없으면 빈 배열이다.
- ✅ `storeStatus`는 `store_status` 테이블의 최신 행(`updated_at desc`) 값이며 행이 없으면 `closed`다.
- ✅ `GET /api/admin/stores/:storeId/summary` — 매장 정보(`businessName, email, businessType, businessNumber, representativeName, address, phoneNumber, storePhoneNumber, hasCompletedSetup, storeStatus, createdAt, lastLoginAt`)와 기간 `metrics`를 반환한다. 목록과 동일한 집계 함수를 호출하므로 같은 기간의 두 응답 수치는 항상 일치한다.
- ✅ `GET /api/admin/stores/:storeId/timeseries?granularity=day|week|month`(기본 `day`) — 기간 내 모든 버킷을 0으로 채워 반환한다. 버킷 필드는 `date`(day: `YYYY-MM-DD`, week: 해당 주 월요일의 `YYYY-MM-DD`, month: `YYYY-MM`), `reservationRevenue`, `paymentRevenue`, `refundedAmount`, `reservationCount`, `completedCount`, `cancelledCount`, `rejectedCount`, `noShowCount`이며 비율은 포함하지 않는다. 주는 **월요일 시작(KST)**이고 양끝 주·월은 기간에 포함된 일자만 합산한 부분 주·부분 월일 수 있다.
- ✅ `GET /api/admin/stores/timeseries?granularity=day|week|month` — **전체 매장 합계**의 추이를 한 번의 호출로 반환한다(매장별 호출 N회 불필요). 버킷 규칙·필드는 위 매장별 추이와 동일하고 응답은 `{ granularity, range: { from, to }, buckets }`다. `search`/`hasCompletedSetup` 필터는 받지 않으며 항상 전체 매장을 합산한다. 이 경로는 `:storeId` 라우트보다 먼저 매칭되어야 한다.
- ✅ `GET /api/admin/stores/:storeId/reservations` — `status`(`no_show`를 포함한 enum 전체)·`from/to`(`created_at` 기준, 미지정 시 기간 필터 없음)·`search`(고객명/전화번호 부분일치 또는 예약 id 일치)·`page/limit`로 조회한다. 응답은 점주 예약 목록 `ReservationListResponseDto`와 동일 형태(그룹 멤버 N건 개별 노출 + `groupId`, `created_at desc`)다.

**지표 정의** (`metrics` 공통 객체, 목록·요약 동일)
- ✅ 모든 예약 지표는 **`created_at`(KST) 코호트**다. 3월에 생성돼 4월에 노쇼된 예약은 3월에 집계된다(F-012와 같은 기준).
- ✅ `reservationRevenue` = `payment_status = paid`인 예약 **행**의 `total_amount` 합(멀티타입은 멤버 행 합산 = 그룹 총액). 예약 `status`는 보지 않으므로 paid 후 취소·노쇼된 건도 포함된다(F-012 동일). 환불 구현 시 `payment_status = refunded`로 바뀐 행은 자동 제외된다.
- ✅ `paymentRevenue` = `payments.status ∈ {SUCCESS, CANCELED, REFUNDED}`이고 `paid_at`이 기간 내인 결제의 `amount_total` 합(총매출). `refundedAmount` = `payments.status ∈ {CANCELED, REFUNDED}`이고 `canceled_at`이 기간 내인 결제의 `amount_total` 합. `paymentCount`는 `paymentRevenue` 대상 결제 건수. 순매출은 클라이언트가 `paymentRevenue − refundedAmount`로 계산한다.
- ✅ 현장결제 예약은 `payments` 행이 없으므로 `paymentRevenue ≤ reservationRevenue`인 것이 정상이다.
- ✅ 예약 건수(`reservationCount`와 상태별 건수)는 **그룹 단위**다. 대표 행(`reservation_group_id IS NULL OR reservation_group_id = id`)만 세고, 그룹 상태는 대표 행의 `status`를 따른다(`NULL`은 `pending`으로 간주). F-012는 행 단위이므로 멀티타입 예약 건수는 두 화면이 다를 수 있다.
- ✅ 상태별 건수는 `pendingCount`(`pending`+`pending_approval`), `activeCount`(`confirmed`+`in_progress`), `completedCount`, `cancelledCount`, `rejectedCount`, `noShowCount`이며 불변식 `reservationCount = 여섯 값의 합`이 항상 성립한다.
- ✅ `noShowRate` = `noShowCount / (completedCount + noShowCount) × 100`, `completionRate` = `completedCount / reservationCount × 100`, `cancellationRate` = `(cancelledCount + rejectedCount) / reservationCount × 100`. 소수 1자리로 반올림하고 분모가 0이면 `null`이다.
- ✅ 정산 테이블(`settlement_*`)과 `daily_statistics`는 읽지 않는다.
- ✅ 탈퇴한 매장(F-001, `closed_at` 있음)은 목록과 그 위에서 계산되는 요약·정렬 대상에서 제외된다.

> ⚠️ **한계(명시)**: 점주가 노쇼 처리하지 않은 미방문 예약은 자동 완료 크론(6시간 유예)에 의해 `completed`가 되어 `noShowRate`가 과소 집계될 수 있다. 부분 환불 금액 컬럼이 없어 `refundedAmount`는 결제 전액 기준이다. 이용일(`start_time`) 기준 보기는 v2 후보(`dateBasis` 파라미터)로 유보한다. 매장 단위 비율은 예약이 적은 매장에서 표본이 작아 변동이 크므로(예: 4건 중 1건 노쇼 = 25%) 응답은 건수를 함께 주며, 표본 부족 표시는 클라이언트가 한다. 직전 기간 대비 증감·순위 번호는 서버가 계산하지 않고 클라이언트가 같은 API를 기간만 바꿔 호출해 계산한다. 휴면·급감 알림, 요일·시간대 분포, 승인 소요시간 등 점주 운영 데이터가 쌓인 뒤 필요한 판단형 지표는 v2 후보로 유보한다.

### F-019 관리자 인증·계정 (`api/admin/auth`, 관리자)
**유저 스토리**: 플랫폼 관리자로서 관리자 API를 안전하게 쓰기 위해 개인 계정으로 로그인해 토큰을 발급받고, 운영자는 관리자 계정을 발급·회수한다.

> 📄 **API 명세**(엔드포인트, 토큰 페이로드, 스키마·마이그레이션, CLI, 구현 가이드): [`docs/api/admin/auth.md`](api/admin/auth.md)
> 상태: **구현완료** — #96. F-018의 선행 기능이다.

**계정**
- ✅ 관리자 가입 API는 없다. 계정은 운영자가 서버에서 CLI(`npm run admin -- create --email <email> [--name <name>]`)로 생성하며, 비밀번호는 프롬프트(또는 `--password-stdin`)로 입력받아 bcryptjs 해시로 저장한다(최소 8자).
- ✅ 같은 CLI로 `deactivate`/`activate`/`reset-password`/`list`를 수행한다. `deactivate`는 `is_active = false`로 바꾸고 해당 관리자의 refresh 토큰을 모두 삭제한다.
- ✅ 저장소는 `admins`(이메일 유니크, `password_hash`, `name`, `is_active`, `login_count`, `login_locked_until`, `last_login_at`)와 `admin_refresh_tokens`(관리자별 refresh 토큰, 만료 시각) 두 테이블이며 마이그레이션 SQL과 함께 운영 DB에 선반영한다.

**로그인·토큰**
- ✅ `POST /api/admin/auth/login` — `{ email, password }` → `{ token, refreshToken, expiresIn, admin: { id, email, name, lastLoginAt } }`. access 토큰 1시간, refresh 토큰 30일(점주와 동일 `JWT_*_EXPIRES_IN`).
- ✅ 이메일 미존재 또는 비밀번호 불일치 → 401 `AUTHENTICATION_FAILED`(`details.remainingAttempts`). 5회 연속 실패 시 10분 잠금 → 401 `ACCOUNT_LOCKED`(`details.lockedUntil`). 로그인 성공 시 실패 카운트·잠금을 초기화하고 `last_login_at`을 갱신한다(F-001과 동일 정책).
- ✅ `is_active = false`인 관리자는 비밀번호가 맞아도 401 `ADMIN_INACTIVE`로 거부된다.
- ✅ 관리자 토큰 페이로드는 `{ adminId, email, role: 'admin', type }`이며 점주·고객 토큰과 **다른 시크릿**(`JWT_ADMIN_ACCESS_TOKEN_SECRET`, `JWT_ADMIN_REFRESH_TOKEN_SECRET`, 각 32자 이상 필수)으로 서명한다. 점주·고객 토큰으로는 관리자 API를 호출할 수 없고, 관리자 토큰으로는 점주·고객 API를 호출할 수 없다.
- ✅ `POST /api/admin/auth/refresh` — `{ refreshToken }` → `{ token, expiresIn }`. 서명 불량 → 401 `TOKEN_INVALID`, DB에 없음 → 401 `TOKEN_NOT_FOUND`, 만료 → 401 `TOKEN_EXPIRED`(해당 행 삭제), 관리자 비활성 → 401 `ADMIN_INACTIVE`.
- ✅ `POST /api/admin/auth/logout` — `{ refreshToken }`을 삭제한다. 미존재 → 404 `TOKEN_NOT_FOUND`.
- ✅ `GET /api/admin/auth/me` — access 토큰으로 본인 정보(`id, email, name, isActive, lastLoginAt, createdAt`)를 조회한다.
- ✅ `PATCH /api/admin/auth/password` — 현재 비밀번호 확인 후 새 비밀번호(최소 8자)로 변경하고, 본인의 refresh 토큰을 모두 삭제한다. 현재 비밀번호 불일치 → 401 `AUTHENTICATION_FAILED`.
- ✅ `AdminAuthGuard`는 매 요청 서명 검증 후 `admins` 행을 조회해 존재·활성 여부를 확인한다(고객 가드와 동일). Bearer 누락 → 401 `AUTHENTICATION_REQUIRED`, 토큰 불량·만료 → 401 `TOKEN_INVALID`, 관리자 없음 → 401 `ADMIN_NOT_FOUND`, 비활성 → 401 `ADMIN_INACTIVE`.
- ✅ `api/admin/auth/*`에는 점주 인증과 같은 레이트리밋(`AUTH_RATE_LIMIT_*`, 15분/5회, 이메일 또는 IP 기준)이 적용된다.
- ✅ 기존 `X-Admin-Token`·`ADMIN_FEEDBACK_TOKEN`·`AdminFeedbackTokenGuard`는 제거되었으며, 피드백 어드민 API(F-014)도 관리자 JWT로만 동작한다.

### F-020 예약 알림 발송 (`notifications`, 시스템)
**유저 스토리**: 시스템으로서 점주와 고객에게 예약 상태를 알리기 위해 알림톡·SMS·Discord·이메일을 발송한다.

- ✅ 발송 트리거는 네 가지다. 비회원 예약 생성(`POST /api/guest/reservations`) → Discord + 점주 알림톡 + 고객 알림, 비회원 취소(`PUT /api/guest/reservations/:id/cancel`) → Discord + 점주 취소 알림톡, 점주 확인 체크아웃(F-021 체크아웃 또는 `PUT /api/reservations/:id/status`로 `completed` 전이)·체크인된 예약의 자동 완료 → 고객 리뷰 요청, 리뷰 작성(F-022)·짐 사진 등록(F-023) → Discord.
- ✅ 점주·고객 예약 API로 생성한 예약에는 알림이 발송되지 않는다. 자동 완료 크론(6시간 유예)으로 `completed`가 된 예약은 **체크인 기록(`actual_start_time`)이 있을 때만** 리뷰 요청을 보낸다(2026-12-10, 체크인 = 실제 방문 증거). 체크인 없는 자동 완료(노쇼 가능성)는 보내지 않는다.
- ✅ 자동 완료 리뷰 요청(`source=auto_complete`)은 픽업이 확인되지 않았으므로 "찾아가셨습니다" 문장이 없는 중립 문구를 쓴다. 이메일은 시간 제한 없이 보내고, 전화번호 채널은 승인된 체크아웃 알림톡 대신 중립 문구 LMS를 한국 시각 09~21시에만 보낸다(그 밖엔 건너뜀). 커밋 후 재조회로 그사이 점주가 체크아웃한 행(`actual_end_time` 있음)은 제외하고, 그룹 예약은 한 번만 보낸다.
- ✅ 모든 발송은 fire-and-forget이다. Solapi·Discord·SMTP 장애는 로그(`notifications.channel_failed`)만 남기고 예약 생성·취소·체크아웃·리뷰 작성의 응답을 바꾸지 않는다. 재시도·재발송·전송 결과 저장은 없다.
- ✅ 점주 수신자는 `notification_phone`(비어 있으면 `phone_number`)과 `notification_phones`(JSON 배열)이며, Solapi 형식으로 정규화(`+82` → `0`)한 뒤 중복을 제거하고 9자리 미만은 버린다. 유효 수신자가 없으면 발송을 건너뛰고, 수신자 하나의 실패가 다른 수신자를 막지 않는다.
- ✅ 점주 예약 생성 알림톡 변수는 `store_name, reservation_code, customer_contact, luggage_list, start_time, end_time, amount, customer_language, action_url`이며 `action_url`은 F-021 점주 액션 링크다. 총액이 0 이하이면 `amount`는 `현장결제`다. 취소 알림톡 변수는 `reservation_code, customer_contact, luggage_list, start_time, cancel_time`이다.
- ✅ 고객 알림 채널은 연락처로 결정된다. 연락처가 이메일(`@` 포함)이면 생성 알림을 보내지 않고, 한국 번호 + `locale=ko`면 알림톡(실패 시 LMS 폴백), 그 외는 로케일별(`ko/en/ja/zh`) LMS를 보낸다. 리뷰 요청은 이메일 연락처면 이메일, 한국 번호 + `ko`면 알림톡(실패 시 LMS), 그 외에는 이메일이 있으면 이메일, 없으면 LMS다.
- ✅ 리뷰 요청 링크는 `www.lifeistravel.io[/locale]/review/{id}?token={qr_code}`이며 예약에 `qr_code`가 없으면 발송을 건너뛴다.
- ✅ 채널별 환경변수(`SOLAPI_*`, `DISCORD_RESERVATION_WEBHOOK_URL`, `EMAIL_*`)가 없으면 해당 채널만 건너뛰며 부팅은 실패하지 않는다. 알림톡 템플릿은 점주 생성·점주 취소·고객 생성·고객 리뷰 요청 4종이다.
- ✅ 예약 생성 확인 메일(연락처에 이메일이 있는 예약 — 비회원·회원·매장 생성 모두)은 HTML 본문 + 글자 대체본으로, 예약 로케일(`ko/en/ja/zh`, 그 외는 `ko`)로 보낸다. 제목은 `[LIT] <예약 완료> · <날짜>`(ko만 상호 포함). 본문: 예약 번호(예약 ID 마지막 `-` 뒤 끝 6자리 대문자 — 랜딩 예약 완료 화면과 같은 값), 한글 상호·주소(`address` + `detail_address`, 외국어 메일은 "택시 기사에게 이 한글 주소를" 안내), 맡기는·찾는 시각(한국 시간, 외국어는 시간대 표기, 날짜가 다르면 두 날짜), 짐 크기별 개수, 금액 + 현장 결제(현금·카드), 맡기기 전 무료 취소·최대 ₩500,000 보상 안내. 매장 외국어 표기는 서버에 두지 않는다.
- ✅ 링크: 매장 페이지(`https://www.lifeistravel.io[/{locale}]/stores/{slug}`, slug 없으면 생략), 지도(ko=네이버 지도 주소 검색, en·ja=Google 좌표 핀, zh=네이버 + Google), 예약 조회(`/reservations?email=`), `RESERVATION_CHAT_LINK_ENABLED=true`이면 매장과의 대화(F-031). ko는 로케일 경로를 붙이지 않는다.
- ✅ 매장에 사용 중인 매장 혜택 쿠폰 정책(`enabled=1`, `type=store_benefit` — 공개 쿠폰 정책 조회와 같은 조건)이 있으면 쿠폰 칸(고정 문구 + 유효일수 = 정책 `validity_days`, 기본 7)과 쿠폰함 버튼(`/coupons?email=`)을 넣는다. 쿠폰 내용은 랜딩 쿠폰함이 보여 준다. 매장·쿠폰 조회가 실패해도 메일은 상호만으로 보낸다.
- ✅ `notifications` 테이블에는 쓰지 않는다. 대시보드 `unreadNotifications`는 이 테이블의 `is_read=false` 건수이지만 코드가 행을 생성하지 않으므로 외부 입력이 없는 한 0이다.

### F-021 점주 알림톡 액션 링크 (`api/owner-actions/reservations`, 점주)
**유저 스토리**: 점주로서 매장 앱 로그인 없이 알림톡의 링크만으로 예약을 확인하고 체크인·체크아웃·노쇼를 처리한다.

- ✅ 링크는 `www.lifeistravel.io/o/{reservationId}?t={token}`이며 `token`은 `OWNER_ACTION_SECRET`으로 예약 id를 HMAC-SHA256(base64url) 서명한 값이다. 만료·폐기가 없고 시크릿 교체로만 무효화된다. 예약 A의 토큰은 예약 B에 쓸 수 없다.
- ✅ `OWNER_ACTION_SECRET` 미설정 시 모든 액션 라우트가 401로 잠긴다(fail-closed). 토큰 누락·불일치 → 401 `UNAUTHORIZED`.
- ✅ `GET /:id` 요약은 대표 예약 기준 상태·시각·타입별 짐 목록·`canMarkNoShow`·`locale`·짐 사진·고객/점주 메모를 반환한다. `customerName`은 실명이 아니라 연락처 표시값(이메일 예약이면 이메일)이며 전화·이메일은 마스킹하지 않는다.
- ✅ `POST /:id/check-in` — `pending/pending_approval/confirmed`에서 `in_progress`로 전이하고 `actual_start_time`을 기록하며, 배정된 보관함을 `occupied`로 바꾼다(F-004). `payment_status`가 `pending`이면 현장결제 수령으로 보고 `paid`로 바꾼다.
- ✅ `POST /:id/check-out` — `pending/pending_approval/confirmed/in_progress`에서 `completed`로 전이하고 `actual_end_time`을 기록하며 보관함을 반납한다. 결제 상태 전환은 체크인과 같고, 성공 시 고객 리뷰 요청 알림(F-020)을 보낸다.
- ✅ `POST /:id/no-show` — F-017과 같은 규칙이며 매장 소유권 검증 대신 토큰으로 예약을 식별한다.
- ✅ 전이는 그룹 멤버 전체에 한 트랜잭션으로 적용되며, 허용 상태가 아닌 멤버가 있거나 경합으로 갱신 행 수가 모자라면 409 `INVALID_TRANSITION`으로 전체를 거부한다. 예약 미존재 → 404 `RESERVATION_NOT_FOUND`.
- ✅ 액션 응답은 `{ id, status, updatedCount }`이며 레이트리밋은 IP당 30 req/min이다.

### F-022 리뷰 (`api/guest/reviews`, `api/reviews`)
**유저 스토리**: 손님으로서 이용 후 매장을 평가하고, 점주로서 리뷰를 확인하고 답글을 단다.

- ✅ `POST /api/guest/reviews` — `reservationId`와 리뷰 요청 링크의 `token`(예약 `qr_code`)으로 본인을 확인한다. 토큰 불일치 → 401, 예약 미존재 → 404.
- ✅ 작성 조건은 `status=completed`이고 방문이 확인된 예약(`actual_end_time` 또는 `actual_start_time` 있음 — 체크인 없는 자동 완료 건 제외)이며 아니면 409 `REVIEW_NOT_ELIGIBLE`. 14일 기준 시각은 `actual_end_time`, 없으면 예정 픽업(`end_time`) — 초과 시 410 `REVIEW_WINDOW_EXPIRED`.
- ✅ 리뷰는 예약 그룹당 1건이다(대표 예약 id 기준, DB 유니크). 중복 → 409 `REVIEW_ALREADY_EXISTS`.
- ✅ `rating`은 1~5 필수, `serviceRating`은 1~5 선택, `comment`는 선택(최대 1000자, 별점만 제출 가능), `photoUrls`는 최대 3개이며 `CF_R2_PUBLIC_URL` 아래의 URL만 허용한다(아니면 400 `INVALID_PHOTO_URL`).
- ✅ 작성자 표시는 저장 시점에 마스킹된다(`010-****-5678`, `ja****@gmail.com`). 원본 연락처는 `reviews`에 저장되지 않는다. 작성 시 Discord 알림(F-020)이 발송된다.
- ✅ 점주는 `GET /api/reviews`(페이지네이션, `filterStatus=all|responded|pending`, `type`), `GET /api/reviews/statistics`(평균 별점·총/답글/미답글 수·별점 분포), `POST /api/reviews/:id/response`(답글 최대 1000자, `status → responded`)를 사용한다. 다른 매장 리뷰 → 404 `REVIEW_NOT_FOUND`. 답글은 덮어쓸 수 있다.
- ✅ 리뷰 상태는 `pending/responded` 두 가지다. 대시보드 `customerSatisfaction`은 이 리뷰의 평균 별점·건수·답글률이다.
- ✅ 비회원 리뷰 작성은 IP당 5 req/min으로 제한된다.

### F-023 사진 업로드·짐 사진 (`api/uploads`, `api/guest/uploads`, `api/customer/uploads`, `api/guest/reservations/*luggage-photos`)
**유저 스토리**: 사용자로서 매장·예약·리뷰 사진을 올리기 위해 R2 업로드 URL을 받고, 손님으로서 맡길 짐의 사진을 예약에 남긴다.

- ✅ `POST /api/uploads/presign`(점주 JWT), `POST /api/customer/uploads/presign`(고객 JWT), `POST /api/guest/uploads/presign`(무인증, IP당 15 req/min)이 Cloudflare R2 PUT 프리사인 URL(5분 유효)을 발급한다. 응답은 `{ uploadUrl, objectKey, publicUrl? }`이며 `publicUrl`은 `CF_R2_PUBLIC_URL` 설정 시에만 포함된다.
- ✅ `contentType`은 `image/jpeg|png|webp`만 허용하고 확장자는 `contentType`에서 결정된다. `folder`는 `stores/|reservations/|reviews/`(비회원은 `reservations/|reviews/`)로 시작해야 한다. 객체 키는 `{folder}/{timestamp}-{uuid}.{ext}`이며 프리사인 경로에는 파일 크기 제한이 없다.
- ✅ `POST /api/guest/reservations/luggage-photos` — 예약 전 multipart 업로드. `uploadToken`(8~64자 영숫자·`_`·`-`) 필수, 파일 최대 3개·각 4MB·jpeg/png/webp, 키는 `guest-luggage/{uploadToken}/{uuid}.{ext}`. 업로드 30일 뒤 폐기는 R2 라이프사이클 규칙이 담당한다(버킷 설정, 코드 밖).
- ✅ 예약 생성 시 `luggageImageUrls`(최대 3)·`uploadToken`·`luggageCustomerMemo`(최대 500자)는 그룹 대표 행에만 저장된다.
- ✅ `PATCH /api/guest/reservations/:id/luggage-photos` — `customerPhone` 또는 `customerEmail`로 본인을 확인하고(불일치 403), 예약 생성 후 24시간 이내에만 허용하며(400 `PHOTO_UPLOAD_WINDOW_EXPIRED`), 기존 사진에 이어 붙이되 최대 10장까지 유지한다. 저장 후 Discord 알림(F-020)이 발송된다.
- ✅ (보유 기간, 개인정보처리방침 2026-12-06 시행) 매일 03:30(KST) `LuggagePhotoRetentionService`가 체크아웃 후 30일이 지난 예약의 짐 사진을 R2와 DB(`reservations`·`notifications.luggage_image_urls`)에서 지운다. 대상은 끝난 예약(`completed`·`cancelled`·`no_show`·`rejected`)이고, 기준 시각은 `actual_end_time`, 없으면 `end_time`이다. R2 삭제가 실패한 예약은 URL을 남겨 다음 날 다시 시도한다. 분쟁 보관 표시 기능은 아직 없어, 분쟁이 접수되면 운영자가 사진을 따로 내려받아 둔다.
- ✅ `PUT /api/reservations/:id/luggage-owner-memo`(점주 JWT) — 점주 메모(최대 500자, 빈 문자열로 삭제)를 저장하며 다른 매장 예약 → 404. 메모와 짐 사진은 F-021 요약에 노출된다.
- ✅ R2 환경변수(`CF_R2_ACCOUNT_ID`, `CF_R2_BUCKET`, `CF_R2_ACCESS_KEY_ID`, `CF_R2_SECRET_ACCESS_KEY`)는 필수이며 없으면 부팅이 실패한다.

### F-024 직원 계정·초대코드·직원 권한 (`api/store/staff`, `api/auth/staff/*`)
**유저 스토리**: 점주로서 직원에게 내 비밀번호를 알려주지 않고 앱을 쓰게 하고, 그만둔 직원은 즉시 끊는다. 직원으로서 이메일 가입 없이 점주가 준 코드만 입력해 예약·체크인 업무를 한다.

> 상태: **구현예정**. 설계 근거와 결정 기록은 Obsidian `lit/Claude/점주앱-직원계정-초대코드-PRD-초안-2026-10`.

**직원 관리 (점주 전용)**
- ✅ `POST /api/store/staff` `{ name }`(1~30자) — 직원을 등록하고 초대코드를 발급한다. 응답 `{ staff, inviteCode, expiresAt }`의 코드는 이 응답에서만 평문으로 내려가고 서버에는 SHA-256 해시만 저장된다.
- ✅ 매장당 해제되지 않은 직원은 최대 10명이다. 초과 시 409 `STAFF_LIMIT_EXCEEDED`.
- ✅ `GET /api/store/staff` — `{ id, name, status, joinedAt, lastActiveAt, pendingInvite: { expiresAt } | null }` 목록. 해제된 직원은 `?includeRevoked=true`일 때만 포함된다.
- ✅ `POST /api/store/staff/:id/invite-code` — 같은 직원에게 코드를 재발급한다. 이 직원의 미사용 코드는 폐기되고, 이미 연결된 기기 세션은 유지된다.
- ✅ `DELETE /api/store/staff/:id` — 직원을 해제한다(`status = revoked`, 직원 refresh 토큰 전부 삭제, 미사용 코드 폐기). 해제 직후 그 직원의 access 토큰도 401 `STAFF_REVOKED`로 거부된다.
- ✅ 다른 매장 직원이거나 이미 해제된 직원을 재발급·해제하면 404 `STAFF_NOT_FOUND`다.

**초대코드**
- ✅ 코드는 헷갈리는 문자(0·O·1·I·L)를 뺀 대문자·숫자 8자이며 `ABCD-EFGH` 형식으로 표시된다. 입력 시 하이픈·공백·대소문자는 무시한다.
- ✅ 코드는 일회용이며 발급 후 24시간 뒤 만료된다.

**직원 시작·나가기**
- ✅ `POST /api/auth/staff/redeem` `{ code }`(무인증, 인증 API 레이트리밋 15분 5회) — 직원 access·refresh 토큰과 `user_info`(`role: 'staff'`, `staffId`, 직원 이름, 매장 기본 정보)를 반환하고, 코드를 사용 처리하며 `joined_at`(최초 1회)·`last_active_at`을 기록한다.
- ✅ 존재하지 않음·만료·사용됨·해제된 직원·탈퇴한 매장의 코드는 모두 400 `INVITE_CODE_INVALID` 하나로 응답한다.
- ✅ 직원 access 토큰 페이로드는 `{ storeId, staffId, type, role: 'staff' }`다.
- ✅ 직원 refresh 토큰으로 `POST /api/auth/refresh` 하면 직원이 `active`이고 매장이 탈퇴 상태가 아닐 때만 직원 access 토큰을 발급하고 `last_active_at`을 갱신한다. 아니면 401 `STAFF_REVOKED`.
- ✅ `POST /api/auth/logout`은 직원 refresh 토큰에도 동작한다(그 기기만 로그아웃).
- ✅ `POST /api/auth/staff/leave`(직원 JWT) — 직원 스스로 나간다. 해제와 같은 처리에 더해 이름을 `탈퇴한 직원`으로 익명화한다.

**직원 권한 (기본 거부)**
- ✅ 직원 토큰은 아래 허용 목록의 API만 호출할 수 있고, 그 밖의 점주 API는 403 `OWNER_ONLY`다. 점주 토큰은 기존과 같이 모든 점주 API를 쓴다.
- ✅ 직원 허용: 예약 목록·상세·생성·승인·체크인·노쇼·짐 점주 메모(`GET/POST /api/reservations`, `GET :id`, `GET by-code/:code`, `PUT :id/approve|checkin|no-show|luggage-owner-memo`), 예약 상태 변경(`PUT :id/status`, 단 아래 제한), 업로드 프리사인(`POST /api/uploads/presign`), 보관함 조회(`GET /api/storages`, `GET :id`), 영업 상태(`GET/PUT /api/store/status`, `POST open|close`), 매장 정보·설정 조회(`GET /api/store`, `GET /api/store/settings`), 대시보드 요약·실시간(`GET /api/dashboard/summary|realtime`), 리뷰 조회(`GET /api/reviews`, `GET statistics`), 쿠폰 정책 조회(`GET /api/store/coupons/policies`, `GET :id`), 본인 세션(`POST /api/auth/refresh|logout|staff/leave`), 푸시 기기 등록·해제(`POST/DELETE /api/store/push-devices`, F-025), 예약 메시지 조회·답장(`GET /api/store/message-threads`, `GET/POST /api/store/reservations/:id/messages`, F-031).
- ✅ 직원은 예약 거절·취소(`PUT :id/reject|cancel`)를 할 수 없고, `PUT :id/status`로도 `rejected`·`cancelled`로 바꿀 수 없다(403 `OWNER_ONLY`).
- ✅ 직원이 받는 대시보드 `summary`·`realtime` 응답의 매출 금액 필드는 `null`이다.
- ✅ 직원이 받는 `GET /api/store` 응답과 redeem `user_info`에는 점주 개인·사업자 신원 정보(`email`, `phoneNumber`, `notificationPhone(s)`, `businessNumber`, `representativeName`)가 비어 있다(`null`/`[]`).
- ✅ 점주 로그인·가입 응답 `user_info.role`은 `owner`, 직원 redeem 응답은 `staff`다.
- ✅ 직원 요청마다 직원 `status = active`와 매장 `closed_at IS NULL`을 DB로 확인한다. 점주 요청은 DB 확인 없이 토큰만 검증한다(기존과 동일).
- ✅ 점주 알림톡 액션 링크(F-021)는 별도 토큰 방식이라 영향이 없다.

### F-025 매장 앱 푸시 알림 (`api/store/push-devices`)
**유저 스토리**: 점주·직원으로서 앱을 켜 두지 않아도 새 예약과 예약 취소를 휴대폰 알림으로 바로 안다.

- ✅ `POST /api/store/push-devices`(점주·직원 JWT, 본문 `{ pushToken, platform: 'ios'|'android' }`)로 이 기기의 FCM 토큰을 등록한다. 직원 토큰은 `staff_id`와 함께 저장된다.
- ✅ 토큰은 기기당 하나(`uniq_store_push_token`)다. 같은 토큰이 다른 매장·직원으로 다시 등록되면 행이 새 소유자로 옮겨가 이전 매장 알림은 더 오지 않는다.
- ✅ `DELETE /api/store/push-devices`(본문 `{ pushToken }`)는 호출한 매장의 토큰만 지운다. 앱은 로그아웃·직원 나가기 전에 호출한다.
- ✅ 비회원·고객 예약 생성(`sendCreateNotification`)과 고객 예약 취소(`sendCancelNotification`) 때 그 매장의 점주 기기와 **활성** 직원 기기로 푸시한다. 해제된 직원 기기는 받지 않는다.
- ✅ 푸시 문구는 점주 알림톡처럼 한국어 고정이다. 새 예약 `새 예약이 들어왔어요` / `<고객명> · <짐> · <시작 시각>`, 취소 `예약이 취소됐어요` / `<시작 시각> 예약[ N건]이 취소됐어요.` 금액은 넣지 않는다(직원 매출 가림과 같은 이유).
- ✅ 푸시 `data`는 `{ type: 'reservation_created'|'reservation_cancelled', reservationId }`다. 손님 메시지(F-031)는 `{ type: 'reservation_message', reservationId, storeId }`다.
- ✅ FCM이 `registration-token-not-registered`·`invalid-registration-token`으로 답한 토큰은 발송 직후 삭제한다.
- ✅ 직원 해제·나가기 시 그 직원 기기 토큰을, 점주 탈퇴 시 매장의 모든 기기 토큰을 같은 트랜잭션에서 삭제한다.
- ✅ `FIREBASE_SERVICE_ACCOUNT_BASE64`(서비스 계정 JSON의 base64)가 없으면 푸시 채널만 건너뛴다. 푸시 실패는 다른 알림 채널과 예약 결과에 영향을 주지 않는다(`channel: 'push_store'` error 로그).

### F-026 점주 계정·다매장 (`api/auth/*`)
**유저 스토리**: 매장을 여러 개 운영하는 점주로서 이메일 하나로 로그인해 매장을 오가고, 새 매장을 앱에서 추가하며, 매장 하나만 닫을 수도 있다. 모든 매장의 새 예약·취소 푸시를 한 휴대폰으로 받는다.

**구조**
- ✅ 로그인 주체는 `owners`(이메일·비밀번호·로그인 잠금)이고, `stores.owner_id`로 점주 1명이 매장 N개를 가진다. 매장 단위 토큰(access·refresh, `storeId` 포함)과 그 밖의 점주 API는 그대로다.
- ✅ 마이그레이션은 `closed_at IS NULL`인 매장마다 점주를 1명씩 만든다(`id = owner_<storeId>`, 이메일·비밀번호 해시·로그인 잠금 값 복사). 같은 사람의 매장 합치기는 운영 SQL로 따로 한다.
- ✅ `stores.email`·`stores.password_hash`는 더 이상 로그인에 쓰지 않는다(NULL 허용, 롤백 대비로 기존 값은 남김). 앱에서 추가한 매장은 `stores.email = NULL`이다.
- ✅ 직원(F-024)은 지금처럼 매장 단위다.

**로그인·매장 선택**
- ✅ `POST /api/auth/login`은 점주 이메일·비밀번호를 확인하고(잠금 정책은 F-001과 같고 `owners`에 기록), 열린 매장 중 `last_login_at`이 가장 최근인 매장(같으면 먼저 만든 매장)의 토큰을 발급한다. 응답은 기존 형식에 `stores: [{ storeId, businessName, profileImageUrl, hasCompletedSetup }]`(열린 매장, 만든 순)를 더한다.
- ✅ 열린 매장이 하나도 없는 점주(탈퇴 등)는 로그인할 수 없다(401 `AUTHENTICATION_FAILED`).
- ✅ `GET /api/auth/stores`(점주 토큰)는 같은 점주의 열린 매장 목록을 준다.
- ✅ `POST /api/auth/stores/:storeId/session`(점주 토큰, 본문 `{ refreshToken? }`)은 같은 점주의 열린 매장이면 그 매장 토큰을 새로 발급하고(응답 형식은 로그인과 같음), 본문의 이전 refresh 토큰이 같은 점주 매장 것이면 지운다. 다른 점주 매장이거나 닫힌 매장이면 404 `STORE_NOT_FOUND`.
- ✅ 직원 토큰은 위 매장 API를 쓸 수 없다(403 `OWNER_ONLY`).

**매장 추가**
- ✅ `POST /api/auth/stores`(점주 토큰, 본문은 회원가입에서 이메일·비밀번호를 뺀 매장 정보)는 같은 점주 아래 새 매장을 만들고(영업 상태 `closed`, 설정 기본값, 사업자번호 중복 검사는 가입과 같음) 그 매장 토큰을 발급한다(응답 형식은 로그인과 같음). 이메일 인증은 다시 하지 않는다.

**비밀번호·회원가입**
- ✅ 비밀번호 변경(`PATCH /api/auth/password`)은 점주 비밀번호를 바꾸고 그 점주 **모든 매장**의 점주 refresh 토큰을 지운다(직원 세션은 유지).
- ✅ 회원가입(`register`)은 점주와 첫 매장을 함께 만든다. 이메일 중복·인증 발송 검사는 `owners.email` 기준이다.

**회원탈퇴·매장 폐점**
- ✅ 회원탈퇴(`POST /api/auth/withdraw`)는 점주 계정을 지우는 것이다. 그 점주의 열린 매장 전체에 진행 중 예약이 하나라도 있으면 409 `ACTIVE_RESERVATIONS_EXIST`(`details.count` = 전체 합). 성공하면 모든 매장을 F-001 탈퇴 규칙대로 익명화·폐점하고, 점주는 이메일 `withdrawn_<ownerId>@withdrawn.invalid`·로그인 불가 해시·`withdrawn_at`으로 익명화하며, 점주 기기 푸시 토큰을 지운다. 같은 이메일로 다시 가입할 수 있다.
- ✅ 매장 폐점(`POST /api/auth/store-closure`, 점주 토큰, 본문 `{ password }`)은 토큰의 매장 하나만 같은 규칙으로 익명화·폐점하고, 폐점한 매장 토큰은 더 쓸 수 없으므로 **남은 매장 중 최근 매장의 세션**(로그인과 같은 응답)을 발급한다. 비밀번호 불일치 401 `INVALID_CURRENT_PASSWORD`, 진행 중 예약 409 `ACTIVE_RESERVATIONS_EXIST`, **점주의 마지막 열린 매장이면 409 `LAST_STORE`**(회원탈퇴를 안내). 인증 API와 같은 레이트리밋이다.
- ✅ 회원탈퇴·매장 폐점이 성공하면 `LANDING_DEPLOY_HOOK_URL`(Vercel Deploy Hook)로 랜딩 재빌드를 요청한다. 랜딩은 빌드 때 고객 매장 목록을 받아 폐점 매장을 정적 매장 페이지·가이드 목록에서 뺀다. 훅이 없거나 실패해도 탈퇴·폐점은 그대로 성공한다(기다리지 않고 로그만 남김).

**푸시(F-025 변경)**
- ✅ 점주 기기는 `store_push_devices.owner_id`로 저장되어, 지금 어느 매장으로 들어가 있든 **그 점주의 모든 매장** 새 예약·취소를 받는다. 직원 기기는 자기 매장만 받는다.
- ✅ 푸시 제목 앞에 `[매장명]`을 붙이고, `data`에 `storeId`를 넣는다.

### F-027 테스트 매장 (`stores.is_test`)
**유저 스토리**: 운영팀으로서 실서버에 테스트·앱 심사용 매장을 두고 예약·푸시를 실제처럼 시험하되, 손님에게는 이 매장이 보이지 않게 한다.

- ✅ `stores.is_test`(기본 0)가 1인 매장은 고객 매장 목록·검색(`GET /api/customer/stores`)에 나오지 않는다.
- ✅ 테스트 매장도 id·slug로 상세 조회와 예약 생성이 된다(링크를 아는 사람만 접근). 점주 앱 로그인·푸시 등 점주 기능은 일반 매장과 같다.
- ✅ 테스트 매장 지정·해제는 운영 SQL로 한다(`UPDATE stores SET is_test = 1 WHERE id = ?`). 관리자 화면은 아직 없다.

---
### F-028 매장 정보 자동 번역 (`store_translations`)
**유저 스토리**: 외국인 손님으로서 새로 입점한 매장도 매장명·소개·주소를 내 언어로 바로 보고 싶다. 운영팀으로서 매장마다 손으로 번역하지 않아도 되게 한다.

- ✅ 서버가 1분마다 영업 중(폐점·테스트 매장 제외) 매장의 `business_name`·`description`·`address`를 영어(en)·일본어(ja)·중국어 간체(zh)로 번역해 `store_translations`에 저장한다. 가입·매장 추가·정보 수정 뒤 보통 1~2분 안에 번역이 생긴다.
- ✅ 원문의 sha256(`source_hash`)을 함께 저장하고, 원문이 바뀐 필드만 다시 번역한다. 원문이 그대로면 Claude API를 부르지 않는다. 원문이 비면 그 필드의 자동 번역을 지운다.
- ✅ `source = 'manual'`인 번역(사람이 고친 것)은 원문이 바뀌어도 자동 번역이 덮어쓰거나 지우지 않는다.
- ✅ 번역은 Claude API(`ANTHROPIC_API_KEY`, 모델 `STORE_TRANSLATION_MODEL` 기본 `claude-opus-5-5`)로 한다. 키가 없으면 번역만 건너뛰고 다른 기능은 그대로 동작한다. 한 번에 최대 3개 매장을 번역하고, 실패한 매장은 1시간 뒤 다시 시도한다. 호출마다 토큰 사용량과 추정 비용을 로그에 남긴다.
- ✅ 고객 매장 목록·상세(`GET /api/customer/stores`, `/:storeId`) 응답에 `translations: { en?: { businessName?, description?, address? }, ja?: …, zh?: … }`가 붙는다. 번역이 없는 언어·필드는 빠지며, 화면은 번역이 없으면 한국어 원문을 쓴다.

### F-029 관리자 예약 안내 메시지 발송 (`api/admin/messages`, 관리자)
**유저 스토리**: 플랫폼 관리자로서 매장 사정으로 취소된 예약이나 찾는 시각을 손님에게 알리기 위해, 예약을 골라 손님 언어로 문자나 이메일을 보내고 결과를 확인한다.

> 📄 **API 명세**: [`docs/api/admin/messages.md`](api/admin/messages.md)
> 예약 안내 전용이다. 광고·이벤트 문자는 보내지 않는다(비회원 예약에는 마케팅 수신 동의 항목이 없다).

- ✅ 인증·레이트리밋은 F-018과 같다(`AdminAuthGuard`, IP당 60 req/min).
- ✅ `POST /api/admin/messages`는 예약 번호(최대 100개)와 언어별 문장만 받는다. 연락처는 서버가 DB에서 찾으며, 요청으로 전화번호·이메일을 넣을 수 없다.
- ✅ 채널은 저장된 연락처로 정한다. 010 휴대폰이면 문자(LMS), 아니면 이메일이 있을 때 이메일(`customer_email`, 없으면 이메일이 들어 있는 `customer_phone`), 둘 다 아니면 건너뛴다(`NO_CONTACT`). 010이 아닌 번호로는 문자를 보내지 않는다.
- ✅ 문장은 예약 `locale`(`ko/en/ja/zh`, 그 외는 `ko`)의 것을 쓰고 `{name}`·`{store}`·`{start}`·`{end}`를 채운다. 매장명은 번역(F-028)이 있으면 번역된 이름, 시각은 한국 시간이다. 그 밖의 중괄호는 400 `VALIDATION_ERROR`다.
- ✅ 같은 예약 그룹의 행을 여러 개 넘겨도 손님에게는 한 통만 간다.
- ✅ `kind=cancel`은 그룹의 모든 행이 `cancelled` 또는 `rejected`일 때만 보낸다. 하나라도 살아 있으면 건너뛴다(`NOT_CANCELLED`). `{end}`를 쓰는데 찾는 시각이 없는 예약은 건너뛴다(`NO_END_TIME`).
- ✅ 없는 예약 번호가 있으면 404 `RESERVATION_NOT_FOUND`, 받는 손님 언어의 문장이 없으면 400 `TEXT_MISSING`, 필요한 채널의 환경변수가 없으면 503 `MESSAGE_CONFIG_MISSING`이며 한 통도 보내지 않는다.
- ✅ 받는 손님이 2명 이상이면 한국 시각 09~21시에만 보낸다. 그 밖에는 409 `QUIET_HOURS`다.
- ✅ `dryRun=true`면 발송도 저장도 하지 않고 받는 손님·채널·완성된 문장만 돌려준다(밤에도 가능).
- ✅ 같은 `requestId`가 다시 오면 다시 보내지 않고 저장된 결과를 돌려준다. 동시에 와도 유니크 키(`request_id`, `reservation_id`)로 한 번만 보낸다.
- ✅ 한 명이 실패해도 나머지는 보내고 건별 결과(`accepted`/`failed`/`skipped`)를 200으로 돌려준다. `accepted`는 문자 업체·메일 서버가 접수했다는 뜻이며 수신 확인이 아니다.
- ✅ 보내기 전에 `admin_messages`에 `pending`으로 저장하고 보낸 뒤 결과를 갱신한다. `pending`으로 남은 건은 자동으로 다시 보내지 않는다.
- ✅ `GET /api/admin/messages?reservationId=&page=&limit=`는 발송 기록을 최신순으로 돌려준다.
- ✅ 연락처는 `admin_messages`에 저장하지 않고, 서버 로그에 연락처와 본문을 남기지 않는다. 본문(`body`)은 90일 뒤 비운다(매일 03:40 KST).
- ✅ 이 API는 예약 상태를 바꾸지 않는다.

### F-030 관리자 예약 취소 (`api/admin/reservations/:id/cancel`, 관리자)

상세: [`docs/api/admin/reservations.md`](api/admin/reservations.md)

- 유저 스토리: 운영자로서, 매장이 갑자기 쉬게 됐을 때 매장 앱을 거치지 않고 예약을 취소하고 싶다.
- ✅ 인증·레이트리밋은 F-018과 같다(`AdminAuthGuard`, IP당 60 req/min).
- ✅ `pending`·`pending_approval`·`confirmed`만 취소한다. 묶음 예약은 전체를 취소하며, 보관 중·완료·노쇼 행이 하나라도 있으면 409 `NOT_CANCELLABLE`이고 아무것도 바꾸지 않는다.
- ✅ 결제된(`paid`) 예약은 409 `ALREADY_PAID`다. 환불은 하지 않는다.
- ✅ 배정된 보관함을 풀고, 손님 취소와 같은 점주 알림을 보낸다. 손님에게는 보내지 않는다(F-029로 따로 보낸다).
- ✅ 이미 취소·거절된 예약이면 바꾸지 않고 `cancelledCount: 0`으로 성공하며 알림도 다시 보내지 않는다.
- ✅ 누가 취소했는지는 서버 로그(`admin_reservation.cancelled`의 `adminId`)에 남는다.

### F-031 손님 ↔ 매장 예약 메시지 (자동 번역)
**유저 스토리**: 예약한 손님과 매장(점주·직원)으로서, 서로 자기 언어로 쓰고 읽으며 도착 시간 같은 짧은 연락을 주고받는다.

> 📄 **API 명세**: [`docs/api/reservation-messages.md`](api/reservation-messages.md) · 배경과 결정: [`docs/reservation-messages/design.md`](reservation-messages/design.md)

**접근**
- ✅ 손님은 예약마다 만든 `reservations.chat_token`으로만 대화를 열 수 있다. `qr_code`(accessToken)·전화번호·이메일로는 열 수 없다(404 `RESERVATION_NOT_FOUND`).
- ✅ `chat_token`은 비회원 예약 생성 응답의 `chatToken`과 손님 메일의 대화 링크로만 나간다. 예약 조회·목록 응답에는 어떤 상태에서도 없다.
- ✅ `chat_token`이 없는 예약(배포 전 예약, 회원·매장이 만든 예약)은 대화가 닫혀 있다.
- ✅ 매장은 점주·직원 JWT로 자기 매장 예약의 대화만 본다. 직원이 보내면 `sender_staff_id`를 남긴다.

**대화방**
- ✅ 예약 그룹 하나에 대화방 하나다. 그룹의 어느 예약 id로 와도 같은 대화방이며, 첫 메시지를 보낼 때 만들어진다.
- ✅ 그룹에 `confirmed`·`in_progress`가 있으면 열려 있고, 모두 끝났으면 `completed` 예약의 `COALESCE(actual_end_time, end_time) + 24시간`까지 열려 있다. 그 밖에는 읽기만 되고 보내면 409 `THREAD_CLOSED`다.
- ✅ 메시지는 앞뒤 공백을 빼고 1~1,000자다. 넘으면 400 `MESSAGE_TOO_LONG`이다. 손님은 대화 하나에 10분 20건까지 보낼 수 있다(넘으면 429).
- ✅ 조회는 최근 50개, `after`를 주면 그 뒤 메시지만 오래된 순으로 최대 50개다.

**번역**
- ✅ 보낼 때 한 번 번역해 저장한다(손님 → 매장은 한국어, 매장 → 손님은 예약 언어). 같은 언어와 빠른 답장은 번역 API를 부르지 않는다.
- ✅ 번역은 Claude API(`ANTHROPIC_API_KEY`, 모델 `CHAT_TRANSLATION_MODEL` 기본 `claude-haiku-5-5`)로 하고 3초 안에 끝나지 않거나 실패하면 원문을 전달한다(`translateFailed: true`). 키가 없어도 대화는 동작한다.
- ✅ 메시지 안의 지시문은 따르지 않고 번역만 한다.

**알림**
- ✅ 손님 메시지는 영업 중이면 바로 매장 푸시(F-025)로 보낸다. 영업시간 밖이면 문을 연 뒤 10분 안에 매장마다 한 번만 보내고, 그 전에 매장이 답하면 보내지 않는다. 영업시간 정보가 없는 매장은 바로 보낸다.
- ✅ 매장 답장은 3분 동안 모아 손님 메일 한 통으로 보낸다. 그사이 손님이 대화 화면에서 봤으면 보내지 않는다. 이메일이 없는 예약에는 보내지 않는다.
- ✅ 예약 완료 메일(F-020)의 "매장에 메시지 보내기" 버튼은 `RESERVATION_CHAT_LINK_ENABLED=true`일 때만 들어간다(랜딩 대화 화면 배포 후 켠다).
- ✅ 매장 예약 목록(`GET /api/reservations`)의 `needsReply`는 대화가 열려 있고 마지막 메시지를 손님이 보냈을 때 `true`다.

**개인정보**
- ✅ 대화가 닫히고 90일이 지나면 대화를 삭제한다(매일 03:50 KST).
- ✅ 대화 응답에 전화번호·이메일을 넣지 않고, 로그에 메시지 본문과 토큰을 남기지 않는다. 관리자 열람 기능은 없다.

---

## 4. 비기능 요구사항 (NFR)

### 4.1 응답 포맷 (ApiResponseInterceptor)
- ✅ 성공 응답은 `{ success: true, data: {...}, timestamp }` 형태다.
- ✅ 실패 응답은 `{ success: false, error: { code, message, details }, timestamp }` 형태다.

### 4.2 입력 검증
- ✅ 모든 입력 DTO는 class-validator로 검증되며, `whitelist + forbidNonWhitelisted`로 미정의 필드는 거부된다.
- ✅ `transform`(암묵 변환)과 커스텀 `createValidationException`이 적용된다.

### 4.3 레이트리밋 (@nestjs/throttler)

| 대상 | 제한 |
|------|------|
| 점주 인증 API | 15분 / 5회 (`AUTH_RATE_LIMIT_*`) |
| 점주 로그인(`POST /api/auth/login`) | 10 req/min (이메일) |
| 비회원 예약(기본) | 10 req/min |
| 비회원 예약 cleanup | 3 req/min |
| 비회원 availability/상세 | 30 req/min |
| PIN 검증 | 5 req/min |
| 소셜 로그인 | 10 req/min |
| 관리자 로그인·refresh(`api/admin/auth`) | 15분 / 5회 (`AUTH_RATE_LIMIT_*`) |
| 관리자 API(`api/admin/stores`, `api/admin/feedbacks`, `api/admin/messages`) | 60 req/min (IP) |
| 점주 알림톡 액션 링크(`api/owner-actions/*`) | 30 req/min (IP) |
| 비회원 리뷰 작성(`api/guest/reviews`) | 5 req/min (IP) |
| 손님 예약 메시지 조회 | 120 req/min (IP) |
| 손님 예약 메시지 보내기 | 10분 / 20건 (대화 토큰) |
| 비회원 업로드 프리사인(`api/guest/uploads/presign`) | 15 req/min (IP) |
| 비회원 짐 사진 multipart 업로드 | 10 req/min (비회원 예약 기본값 상속) |

> 전역 스로틀러(`APP_GUARD`)는 없다. 표에 없는 JWT 보호 라우트(점주·고객 프리사인, 점주 리뷰 API, 점주 짐 사진 메모 등)에는 레이트리밋이 적용되지 않는다.

### 4.4 보안
- ✅ 비밀번호는 bcryptjs 해시로 저장된다.
- ✅ JWT는 Access 1시간 / Refresh 30일 만료다.
- ✅ 피드백 IP는 `FEEDBACK_IP_HASH_SECRET`로 해시 저장된다.
- ✅ 관리자 비밀번호는 bcryptjs 해시로 저장되고, 관리자 JWT는 점주·고객과 다른 시크릿(`JWT_ADMIN_*_SECRET`)으로 서명된다.

### 4.5 로깅
- ✅ pino 구조화 로그(`LOG_LEVEL`)로 주요 도메인 이벤트를 기록한다.

### 4.6 레거시 호환
- ✅ Flutter/Express 호환을 위해 일부 snake_case·옵션 필드를 유지한다(`common/transformers`).

### 4.7 스택 / 런타임 / 운영
- ✅ 스택: NestJS 11 · TypeScript 5.7 · Prisma 7(MariaDB/MySQL 어댑터) · JWT · class-validator/Joi · Swagger · nestjs-pino · @nestjs/throttler · nodemailer · bcryptjs, Node 22.
- ✅ 계층: Controller(라우팅/검증) → Service(Query/Command 분리) → PrismaService(전역) → MySQL.
- ✅ 전역 prefix는 없으며 경로 prefix(`api/...`)는 각 컨트롤러 데코레이터에서 직접 선언한다.
- ✅ CORS(`CORS_ORIGIN`, credentials), Swagger(`SWAGGER_ENABLED`), 기본 포트 4000.
- ✅ 기능 모듈 17개(`src/app.module.ts`): addresses, auth, admin-auth, admin, customer-auth, customer-stores, coupons, health, stores, storages, reservations, dashboard, feedbacks, notifications, uploads, owner-actions, reviews. 인프라 모듈은 config, logger(nestjs-pino), schedule, prisma, r2-storage다.
- ✅ DB 스키마는 DB 우선 → `prisma db pull` 동기화로 관리하며, 변경 SQL은 `prisma/migrations/`에 병행 기록한다. 프로덕션 변경 시 영향도/롤백 계획을 필수로 한다.

---

## 5. 이번 버전 제외 범위 (Won't this version)

아래는 DB·스키마(또는 일부 DTO)가 존재하지만 **로직이 구현되지 않은 영역**으로, 이번 버전에서 제외한다.

| 제외 항목 | 사유 / 현재 상태 | 관련 테이블·자원 |
|-----------|------------------|------------------|
| 결제(PG/Toss) 연동 | 스키마만 존재, 로직 없음. (예약 생성→결제링크→웹훅→`payment_status=paid` 흐름 미구현) | `payments`, `payment_webhooks` |
| 알림 이력·재발송·리마인더 | 발송 자체는 F-020으로 구현됨. `notifications` 테이블은 대시보드의 미읽음 건수 읽기만 있고 쓰기·목록·읽음 처리 API가 없으며, 전송 결과 저장·재시도·리마인더 발송 없음(관리자가 직접 보낸 메시지의 기록은 F-029) | `notifications` |
| 정산(Settlement) | 스키마만 존재(수수료 기본 0.2), 생성·지급 로직 없음. F-018 운영 현황 API도 정산 테이블을 읽지 않음 | `settlement_statements`, `store_settlement_accounts`, `settlement_items/logs/errors` |
| 웹푸시 리마인더 | 구독 스키마만 존재, 발송 로직 없음 | `push_subscriptions.sent_reminder_at` |
| 고객센터(문의 티켓) | 스키마만 존재, 로직 없음(리뷰는 F-022로 구현됨) | `support_tickets`, `support_messages` |
| 관리자 쓰기 작업 | 매장 정지·강제 상태 변경·정산 지급 등 관리자 변경 작업. 조회는 F-018, 인증·계정은 F-019, 예약 안내 메시지 발송은 F-029, 예약 취소는 F-030으로 이동. 관리자 계정 관리 API(초대·비활성화)는 CLI로 대체하고 API는 두지 않음 | (운영 기능 전반) |
| Naver/Apple 소셜 로그인 | enum/스키마만 존재, 검증 로직 없음(kakao만 구현) | `customer_auth_providers` |

---

## 부록: PRD 정확성 검증 방법

이 PRD는 코드 기반 현행 문서이므로 다음으로 정확성을 검증한다.

- **엔드포인트**: 각 `src/modules/**/*.controller.ts`의 `@Controller`/메서드 데코레이터와 §2~§3 경로 대조.
- **데이터 모델·enum**: `prisma/schema.prisma`의 enum/필드와 본문 규칙 대조.
- **동작 규칙**: 멀티타입은 `reservations/services/guest-reservation.service.ts`·`mappers/guest-reservation.mapper.ts`, 가격은 `reservations/pricing/reservation-pricing.service.ts`로 교차 확인.
- **빌드/실행**: `npm run build`, `npm run start:dev`, Swagger(`/docs`)로 실제 노출 스펙 대조. `npm test`로 도메인 규칙 회귀 확인.
