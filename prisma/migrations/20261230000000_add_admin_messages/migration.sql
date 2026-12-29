-- 관리자가 손님에게 보낸 예약 안내 메시지 기록(F-029). 예약 그룹 하나가 한 행.
-- 서버 배포 전에 먼저 적용해야 한다: 본문 파기 cron과 관리자 메시지 API가 이 테이블을 쓴다.
-- 외래키를 두지 않는다: 예약이 지워져도 발송 기록은 남긴다. 연락처는 저장하지 않는다.
-- 롤백: 서버를 이전 버전으로 되돌린 뒤 DROP TABLE `admin_messages`;
CREATE TABLE `admin_messages` (
  `id`                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `request_id`          CHAR(36)     NOT NULL,
  `admin_id`            VARCHAR(255) NOT NULL,
  `reservation_id`      VARCHAR(255) NOT NULL,
  `kind`                ENUM('custom', 'cancel', 'pickup') NOT NULL,
  `channel`             ENUM('sms', 'email') NULL,
  `locale`              VARCHAR(5)   NOT NULL,
  `body`                TEXT         NULL,
  `status`              ENUM('pending', 'accepted', 'failed', 'skipped') NOT NULL,
  `reason`              VARCHAR(100) NULL,
  `provider_message_id` VARCHAR(100) NULL,
  `created_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_admin_message_request` (`request_id`, `reservation_id`),
  KEY `idx_admin_message_reservation` (`reservation_id`, `created_at`),
  KEY `idx_admin_message_created` (`created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
