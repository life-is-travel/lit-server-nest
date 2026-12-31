-- 손님 ↔ 매장 예약 메시지(F-031).
-- 서버 배포 전에 먼저 적용해야 한다: 예약 생성이 chat_token을 쓰고, cron이 새 테이블을 읽는다.
-- 외래키를 reservations·stores로 걸지 않는다: 콜레이션이 달라도 적용되고, 예약이 지워진 대화는 보관 cron이 정리한다.
-- 롤백: 서버를 이전 버전으로 되돌린 뒤
--   DROP TABLE `reservation_messages`; DROP TABLE `reservation_threads`;
--   ALTER TABLE `reservations` DROP INDEX `idx_reservation_chat_token`, DROP COLUMN `chat_token`;

-- 대화 전용 토큰. qr_code는 완료된 예약의 목록 조회(이메일·전화번호)로도 나가므로 쓰지 않는다.
-- 토큰은 대소문자를 구분해야 하므로 ascii_bin. 기존 예약은 NULL(대화 없음).
ALTER TABLE `reservations`
  ADD COLUMN `chat_token` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD INDEX `idx_reservation_chat_token` (`chat_token`);

-- 예약 그룹당 한 행. 첫 메시지를 보낼 때 만든다.
CREATE TABLE `reservation_threads` (
  `reservation_id`               VARCHAR(255) NOT NULL COMMENT '그룹 번호(대표 예약 id)',
  `store_id`                     VARCHAR(255) NOT NULL,
  `last_sender`                  ENUM('customer', 'store') NOT NULL,
  `last_message_at`              DATETIME     NOT NULL,
  `customer_notified_message_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '손님이 화면에서 봤거나 메일로 받은 마지막 매장 메시지',
  `customer_mail_due_at`         DATETIME     NULL COMMENT '답장 메일을 보낼 시각',
  `store_push_pending`           TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '영업시간 밖 메시지 - 문을 열면 푸시',
  `created_at`                   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`reservation_id`),
  KEY `idx_thread_store_sender` (`store_id`, `last_sender`, `last_message_at`),
  KEY `idx_thread_mail_due` (`customer_mail_due_at`),
  KEY `idx_thread_push_pending` (`store_push_pending`),
  KEY `idx_thread_last_message` (`last_message_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `reservation_messages` (
  `id`               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `reservation_id`   VARCHAR(255) NOT NULL,
  `sender`           ENUM('customer', 'store') NOT NULL,
  `sender_staff_id`  VARCHAR(255) NULL COMMENT '직원이 보냈으면 직원 id, 점주면 NULL',
  `quick_code`       VARCHAR(40)  NULL,
  `body`             TEXT         NOT NULL COMMENT '보낸 사람이 쓴 원문',
  `translated_body`  TEXT         NULL COMMENT '받는 사람 언어. NULL이면 원문을 보여준다',
  `translate_status` ENUM('ok', 'failed', 'skipped') NOT NULL,
  `created_at`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_message_thread` (`reservation_id`, `id`),
  CONSTRAINT `reservation_messages_thread_fk` FOREIGN KEY (`reservation_id`) REFERENCES `reservation_threads` (`reservation_id`) ON DELETE CASCADE ON UPDATE NO ACTION
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
