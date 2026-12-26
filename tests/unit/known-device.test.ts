import { describe, expect, it } from 'vitest';
import {
  knownDeviceUser,
  loginNameHash,
  rememberDevice,
} from '../../apps/api/src/auth/known-device.js';
import { encrypt } from '../../apps/api/src/auth/sealed.js';

const key = 'a1'.repeat(32);
const user = '0b0c2f3e-6a52-4c55-9d2e-0f6d3f1c9a11';

describe('profile picture on the sign-in page', () => {
  it('belongs to the user name and the e-mail address of the last sign-in', () => {
    const cookie = rememberDevice(user, ['Reader', 'reader@example.test'], key);
    expect(knownDeviceUser(cookie, loginNameHash('reader'), key)).toBe(user);
    expect(knownDeviceUser(cookie, loginNameHash(' READER@example.test '), key)).toBe(user);
  });
  it('says nothing about other names, without a note or without a name', () => {
    const cookie = rememberDevice(user, ['reader', undefined, ''], key);
    expect(knownDeviceUser(cookie, loginNameHash('someone'), key)).toBeNull();
    expect(knownDeviceUser(cookie, loginNameHash(''), key)).toBeNull();
    expect(knownDeviceUser(cookie, undefined, key)).toBeNull();
    expect(knownDeviceUser(undefined, loginNameHash('reader'), key)).toBeNull();
  });
  it('refuses changed notes, former keys and other sealed values', () => {
    const cookie = rememberDevice(user, ['reader'], key);
    const hash = loginNameHash('reader');
    // The seal is random: always change the first character, also when it already is an A.
    const changed = (cookie[0] === 'A' ? 'B' : 'A') + cookie.slice(1);
    expect(knownDeviceUser(changed, hash, key)).toBeNull();
    expect(knownDeviceUser(cookie, hash, 'b2'.repeat(32))).toBeNull();
    expect(knownDeviceUser(encrypt(JSON.stringify({ user, names: [hash] }), key), hash, key)).toBe(
      null,
    );
  });
  it('keeps names out of the note', () => {
    expect(rememberDevice(user, ['reader'], key)).not.toContain('reader');
  });
});
