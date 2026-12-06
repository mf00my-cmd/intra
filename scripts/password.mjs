import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const parameters = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const key = (password, salt) => scryptSync(password, salt, 32, parameters);

export function hashPassword(password) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + key(password, salt).toString('hex');
}

export function validPassword(password, hash) {
  const [salt, expected] = hash.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(key(password, salt), expected);
}
