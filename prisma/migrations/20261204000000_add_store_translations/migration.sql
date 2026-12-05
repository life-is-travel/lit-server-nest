-- 매장 정보 번역(F-028): 매장명·소개·주소의 영어·일본어·중국어(간체) 번역.
-- 자동 번역(source='auto')은 원문이 바뀌면(source_hash 불일치) 서버가 다시 만든다.
-- 사람이 고친 번역은 source='manual'로 두면 자동 번역이 덮어쓰지 않는다.
-- 콜레이션: stores와 외래키로 이어지므로 store_push_devices와 같은 utf8mb4_unicode_ci.
CREATE TABLE `store_translations` (
  `id`          INT          NOT NULL AUTO_INCREMENT,
  `store_id`    VARCHAR(255) NOT NULL,
  `field`       VARCHAR(32)  NOT NULL,
  `locale`      VARCHAR(8)   NOT NULL,
  `text`        TEXT         NOT NULL,
  `source_hash` CHAR(64)     NOT NULL,
  `source`      ENUM('auto', 'manual') NOT NULL DEFAULT 'auto',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_store_translation` (`store_id`, `field`, `locale`),
  CONSTRAINT `store_translations_store_fk` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
