import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32Decode, base32Encode, totpCode, verifyTotp } from './totp.js';
import { statusMatches } from './checks/types.js';
import { badge } from './badge.js';

test('TOTP matches the RFC 6238 SHA-1 test vectors', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  // RFC 6238 gives 8-digit codes; the last 6 digits are the 6-digit code.
  assert.equal(totpCode(secret, 59_000), '287082');
  assert.equal(totpCode(secret, 1_111_111_109_000), '081804');
  assert.equal(totpCode(secret, 2_000_000_000_000), '279037');
});

test('TOTP accepts one step of clock drift and rejects bad codes', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  const t = 1_111_111_109_000;
  assert.ok(verifyTotp(secret, totpCode(secret, t - 30_000), t));
  assert.ok(!verifyTotp(secret, '000000', t));
  assert.ok(!verifyTotp(secret, '12345', t));
});

test('base32 round-trips', () => {
  const b = Buffer.from([0, 1, 2, 250, 251, 252, 253]);
  assert.deepEqual(base32Decode(base32Encode(b)), b);
});

test('status code rules', () => {
  assert.ok(statusMatches(204));
  assert.ok(!statusMatches(301));
  assert.ok(statusMatches(301, '200-299, 301'));
  assert.ok(statusMatches(404, '4xx'));
  assert.ok(!statusMatches(500, '200-399,401'));
});

test('badge escapes text', () => {
  const svg = badge('<script>', 'up', '#000');
  assert.ok(!svg.includes('<script>'));
});
