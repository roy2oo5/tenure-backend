import { describe, expect, it } from 'vitest';
import {
  AGE_RESTRICTION_MESSAGE,
  calculateAgeFromDob,
  enforceAgeRestriction,
  isAgeAllowed,
} from '../../src/utils/age-restriction';
import { registerSchema } from '../../src/validations/user.validation';

const today = new Date('2026-10-31T12:00:00.000Z');

describe('18+ age restriction', () => {
  it('calculates age around the eighteenth birthday', () => {
    expect(calculateAgeFromDob(new Date('2008-10-31T00:00:00.000Z'), today)).toBe(18);
    expect(calculateAgeFromDob(new Date('2008-11-01T00:00:00.000Z'), today)).toBe(17);
  });

  it('allows users from their eighteenth birthday without an upper age limit', () => {
    expect(isAgeAllowed(new Date('2008-10-31T00:00:00.000Z'), today)).toBe(true);
    expect(isAgeAllowed(new Date('2008-11-01T00:00:00.000Z'), today)).toBe(false);
    expect(isAgeAllowed(new Date('1940-01-01T00:00:00.000Z'), today)).toBe(true);
  });

  it('uses the required rejection message', () => {
    const now = new Date();
    const underageDob = new Date(
      Date.UTC(now.getUTCFullYear() - 17, now.getUTCMonth(), now.getUTCDate()),
    );
    expect(AGE_RESTRICTION_MESSAGE).toBe('You must be at least 18 years old to use this app.');
    expect(() => enforceAgeRestriction(underageDob)).toThrow(AGE_RESTRICTION_MESSAGE);
  });
});

describe('registration DOB validation', () => {
  const registration = {
    email: 'user@example.com',
    password: 'password123',
    deviceId: 'device-id-123456',
  };

  it('rejects an underage registration', () => {
    expect(
      registerSchema.safeParse({
        body: { ...registration, dob: '2020-01-01' },
      }).success,
    ).toBe(false);
  });

  it('accepts an adult registration', () => {
    expect(
      registerSchema.safeParse({
        body: { ...registration, dob: '1990-01-01' },
      }).success,
    ).toBe(true);
  });
});
