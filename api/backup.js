/**
 * SQLite DB 백업 스크립트
 * 실행: node backup.js
 * cron 예: 0 3 * * * cd /home/ec2-user/motishop-api && node backup.js >> /home/ec2-user/backup.log 2>&1
 *
 * 암호화 (선택):
 *   BACKUP_PASSPHRASE 환경변수 설정 시 openssl aes-256-cbc로 암호화한 .enc 파일 생성 후 평문 삭제.
 *   복호화: openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in motishop-XXX.db.enc -out motishop-XXX.db -pass env:BACKUP_PASSPHRASE
 *
 * S3 오프사이트 (선택):
 *   BACKUP_S3_BUCKET 설정 시 암호화본(또는 평문) 업로드. aws cli + IAM role 필요.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const cfg = require('./config');

const src = path.resolve(__dirname, cfg.DB_PATH);
const backupDir = path.resolve(__dirname, 'backup');
if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const plainDest = path.join(backupDir, `motishop-${ts}.db`);

try {
  fs.copyFileSync(src, plainDest);
  console.log(`[backup] ${plainDest} (${fs.statSync(plainDest).size} bytes)`);

  // 암호화 (선택) — BACKUP_PASSPHRASE 설정 시 openssl aes-256-cbc
  let uploadTarget = plainDest;
  const pass = process.env.BACKUP_PASSPHRASE;
  if (pass) {
    const encDest = plainDest + '.enc';
    try {
      execFileSync('openssl', [
        'enc', '-aes-256-cbc', '-salt', '-pbkdf2', '-iter', '100000',
        '-in', plainDest, '-out', encDest, '-pass', 'env:BACKUP_PASSPHRASE'
      ], { stdio: 'inherit' });
      fs.unlinkSync(plainDest); // 평문 즉시 삭제
      uploadTarget = encDest;
      console.log(`[backup] 암호화 완료: ${encDest} (${fs.statSync(encDest).size} bytes)`);
    } catch (e) {
      console.error('[backup] 암호화 실패, 평문 유지:', e.message);
      // 평문 파일은 그대로 두고 S3 업로드도 평문으로 진행 (최악의 경우 로컬 백업은 살림)
    }
  } else {
    console.warn('[backup] BACKUP_PASSPHRASE 미설정 — 평문 백업 (프로덕션 비권장)');
  }

  // S3 외부 백업 (선택) — BACKUP_S3_BUCKET 설정 시 암호화본 또는 평문 업로드
  const s3Bucket = process.env.BACKUP_S3_BUCKET;
  if (s3Bucket) {
    try {
      const s3Path = `s3://${s3Bucket}/motishop/${path.basename(uploadTarget)}`;
      execFileSync('aws', ['s3', 'cp', uploadTarget, s3Path, '--only-show-errors'], { stdio: 'inherit' });
      console.log(`[backup → S3] ${s3Path}`);
    } catch (e) {
      console.error('[backup → S3] 실패 (로컬 백업은 정상):', e.message);
    }
  }

  // 30일 이상된 로컬 백업 자동 정리 (.db, .db.enc 모두)
  const keepDays = 30;
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  for (const f of fs.readdirSync(backupDir)) {
    const p = path.join(backupDir, f);
    if (fs.statSync(p).mtimeMs < cutoff) {
      fs.unlinkSync(p);
      console.log(`[backup] 삭제 (오래됨): ${f}`);
    }
  }
} catch (e) {
  console.error('[backup] 실패:', e.message);
  process.exit(1);
}
