// 쿠폰 코드 — 2026-12-15 보안 개편 (F3/F6/F23)
// 이전: 순차적 fromtheground01~100 — 추측·크리덴셜 스터핑 쉬움
// 현재: crypto.randomBytes 기반 16자 base32 (대소문자 무시 저장)
//
// 신규 코드 생성 운영 절차:
//   1) node -e "console.log(require('./api/coupons').generateCouponCode())" → 발급용
//   2) DB에 수동 INSERT (또는 운영 어드민 UI에서)
//   3) 원장님께 코드 그대로 전달
//
// ⚠️ DB migration TODO (수동 승인 후 별도 작업):
//   - 기존 fromtheground01~100 중 used=0 인 코드 전량 폐기(DELETE)
//   - 사용된 쿠폰(used=1)은 history 유지(이력 보존)
//   - 신규 랜덤 코드로 100건 재발급 후 원장님께 배포
//   - 위 작업은 ADMIN 승인 필요 — 이 파일 변경만으로 DB 변경 없음

const crypto = require('crypto');

// RFC 4648 base32, 1/I/0/O 제거 (사람 혼동 방지)
const BASE32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCouponCode(len = 16) {
  // 16자 × log2(32)=5bit = 80bit 엔트로피 (추측 불가)
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += BASE32[bytes[i] % BASE32.length];
  // 저장은 소문자, 비교 시도 시 normalizeCouponCode 와 일치
  return out.toLowerCase();
}

// 운영 자동 SEED 금지 — 신규 코드는 수동 발급·DB INSERT 로만.
// db.js 의 자동 seed 블록이 이 배열을 참조하므로 빈 배열로 유지(idempotent noop).
const COUPON_CODES = [];

// 입력값 정규화 — 대소문자·공백 관용 (기존 fromtheground* 와 신규 base32 모두 호환)
function normalizeCouponCode(input) {
  if (!input) return '';
  return String(input).trim().toLowerCase().replace(/\s+/g, '');
}

// 표시 문구 복원 — 구포맷 fromtheground{N} 은 원래대로, 신규 코드는 대문자 + 하이픈 4-4-4-4
function displayCouponCode(stored) {
  if (!stored) return '';
  const m = /^fromtheground(\d+)$/.exec(stored);
  if (m) return `From The Ground ${m[1]}`;
  // base32 16자 → XXXX-XXXX-XXXX-XXXX (대문자)
  const up = String(stored).toUpperCase();
  if (/^[A-Z2-9]{16}$/.test(up)) return `${up.slice(0,4)}-${up.slice(4,8)}-${up.slice(8,12)}-${up.slice(12,16)}`;
  return stored;
}

module.exports = {
  COUPON_CODES,
  normalizeCouponCode,
  displayCouponCode,
  generateCouponCode,
};
