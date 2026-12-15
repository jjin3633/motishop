/**
 * TOTP (RFC 6238) — Google Authenticator / Authy 호환
 * SHA-1, 6자리, 30초 주기. 외부 패키지 없이 Node 내장 crypto만 사용.
 *
 * 사용:
 *   const { verifyTOTP, generateSecret, otpauthURL } = require('./totp');
 *   if (!verifyTOTP(secret, code)) return 401;
 */
const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = '';
  for (const c of s) {
    const idx = BASE32_ALPHABET.indexOf(c);
    if (idx === -1) throw new Error('invalid base32 char: ' + c);
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function base32Encode(buf) {
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  }
  const rem = bits.length % 5;
  if (rem) out += BASE32_ALPHABET[parseInt(bits.slice(-rem).padEnd(5, '0'), 2)];
  return out;
}

function generateTOTP(secret, timeMs = Date.now()) {
  const key = base32Decode(secret);
  const counter = Math.floor(timeMs / 30000);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)
  ) % 1000000;
  return String(code).padStart(6, '0');
}

// ±30초 clock skew 허용 (총 3개 윈도우 검증)
function verifyTOTP(secret, code) {
  if (!secret || !code) return false;
  const c = String(code).trim();
  if (!/^\d{6}$/.test(c)) return false;
  const now = Date.now();
  for (const offset of [-30000, 0, 30000]) {
    try {
      if (generateTOTP(secret, now + offset) === c) return true;
    } catch { return false; }
  }
  return false;
}

// 새 secret 생성 (20바이트 → base32 32자)
function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

// Google Authenticator / Authy가 QR로 읽는 otpauth URI
function otpauthURL(secret, label = 'MotiShop:admin', issuer = 'MotiShop') {
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

module.exports = { generateTOTP, verifyTOTP, generateSecret, otpauthURL };

// CLI: node totp.js [setup|verify]
if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'setup') {
    const secret = generateSecret();
    const url = otpauthURL(secret);
    console.log('\n=== TOTP 설정 ===\n');
    console.log('1. 아래 Secret을 EC2의 .env 파일에 추가:');
    console.log(`   ADMIN_TOTP_SECRET=${secret}\n`);
    console.log('2. Google Authenticator 앱으로 아래 URI를 QR로 등록:');
    console.log(`   ${url}\n`);
    console.log('   또는 Secret을 수동 입력 (알고리즘: SHA1, 자릿수: 6, 주기: 30초)\n');
    console.log('3. .env 저장 후 서버 재시작: sudo systemctl restart motishop-api\n');
    console.log('4. 지금 코드 테스트: node totp.js verify ' + secret + ' <앱에_뜨는_6자리>');
  } else if (cmd === 'verify') {
    const secret = process.argv[3];
    const code = process.argv[4];
    if (!secret || !code) {
      console.log('사용: node totp.js verify <secret> <6자리코드>');
      process.exit(1);
    }
    console.log(verifyTOTP(secret, code) ? '✓ 유효' : '✗ 무효');
  } else {
    console.log('사용: node totp.js setup | verify <secret> <6자리코드>');
  }
}
