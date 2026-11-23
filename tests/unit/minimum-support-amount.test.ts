import { describe, expect, it } from 'vitest';
import { createProfileSchema } from '../../src/validations/profile.validation';

const profileBody = {
  fullName: 'Test User',
  dob: '1990-01-01',
  gender: 'Other',
  languages: ['English'],
  categories: ['Travel Support'],
};

describe('profile minimum support amount', () => {
  it.each([1, 4.99])('rejects a category rate below ₹5 (%s)', (rate) => {
    expect(
      createProfileSchema.safeParse({
        body: { ...profileBody, categoryRates: { 'Travel Support': rate } },
      }).success,
    ).toBe(false);
  });

  it('accepts the ₹5 minimum category rate', () => {
    expect(
      createProfileSchema.safeParse({
        body: { ...profileBody, categoryRates: { 'Travel Support': 5 } },
      }).success,
    ).toBe(true);
  });

  it('keeps zero available as the no-rate profile sentinel', () => {
    expect(createProfileSchema.safeParse({ body: { ...profileBody, hourlyRate: 0 } }).success).toBe(
      true,
    );
  });

  it.each([1, 4.99])('rejects a positive legacy hourly rate below ₹5 (%s)', (hourlyRate) => {
    expect(createProfileSchema.safeParse({ body: { ...profileBody, hourlyRate } }).success).toBe(
      false,
    );
  });
});
