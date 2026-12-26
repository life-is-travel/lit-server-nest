-- 특정 날짜만 다른 영업시간([{date:'YYYY-MM-DD',openTime:'HH:mm',closeTime:'HH:mm'}])
-- 서버 배포 전에 먼저 적용해야 한다: 매장 목록 API가 이 테이블의 모든 컬럼을 읽는다.
-- 롤백: 서버를 이전 버전으로 되돌린 뒤 ALTER TABLE `store_operating_hours` DROP COLUMN `special_hours`;
ALTER TABLE `store_operating_hours`
  ADD COLUMN `special_hours` JSON NULL AFTER `public_holiday_hours`;
