import { describe, expect, it } from 'vitest';
import {
  createQuickPickSchema,
  createRequestSchema,
  updateRequestStatusSchema,
} from '../../src/validations/request.validation';

const requestBody = {
  receiverId: 1,
  categoryId: 'travel',
  categoryLabel: 'Travel Companion',
  meetLocation: 'Meeting point',
  fromDateTime: '2026-10-02T10:00:00.000Z',
  toDateTime: '2026-10-02T11:00:00.000Z',
  instantBooking: true,
  responseTime: 5,
  readyToPayTip: true,
};

const quickPickBody = {
  category: 'Travel Companion',
  meetLocation: 'Meeting point',
  latitude: 12.9716,
  longitude: 77.5946,
  hourlyRate: 500,
  durationMinutes: 60,
  responseTime: 5,
  timezoneOffsetMinutes: 330,
  readyToPayTip: true,
};

describe('extra amount payment preference', () => {
  it('allows a standard request with the preference selected and no amount', () => {
    expect(createRequestSchema.safeParse({ body: requestBody }).success).toBe(true);
  });

  it('allows a Quick Pick request with the preference selected and no amount', () => {
    expect(createQuickPickSchema.safeParse({ body: quickPickBody }).success).toBe(true);
  });

  it.each([-1, 0, 4.99])('rejects an extra amount below ₹5 (%s)', (extraSupportAmount) => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, extraSupportAmount },
      }).success,
    ).toBe(false);
  });

  it('accepts the ₹5 minimum extra amount', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, extraSupportAmount: 5 },
      }).success,
    ).toBe(true);
  });
});

describe('flexible support duration', () => {
  it('accepts Depends for a standard request', () => {
    expect(
      createRequestSchema.safeParse({ body: { ...requestBody, toDateTime: null } }).success,
    ).toBe(true);
  });

  it('accepts Depends for a Quick Pick request', () => {
    expect(
      createQuickPickSchema.safeParse({ body: { ...quickPickBody, durationMinutes: null } })
        .success,
    ).toBe(true);
  });
});

describe('minimum hourly support amount', () => {
  it.each([-1, 0, 4.99])('rejects a Quick Pick hourly amount below ₹5 (%s)', (hourlyRate) => {
    expect(
      createQuickPickSchema.safeParse({ body: { ...quickPickBody, hourlyRate } }).success,
    ).toBe(false);
  });

  it('accepts the ₹5 minimum hourly amount', () => {
    expect(
      createQuickPickSchema.safeParse({ body: { ...quickPickBody, hourlyRate: 5 } }).success,
    ).toBe(true);
  });

  it.each([0, 4.99])('rejects a supporter quote below ₹5 (%s)', (hourlyRate) => {
    expect(
      updateRequestStatusSchema.safeParse({
        body: { status: 'confirmed', hourlyRate },
      }).success,
    ).toBe(false);
  });
});

describe('Quick Pick radius', () => {
  it('defaults to 10 km for clients that omit the radius', () => {
    const parsed = createQuickPickSchema.parse({ body: quickPickBody });
    expect(parsed.body.radiusKm).toBe(10);
  });

  it.each([5, 10, 15, 20, 25, 30, 50, 80])('accepts %i km', (radiusKm) => {
    expect(createQuickPickSchema.safeParse({ body: { ...quickPickBody, radiusKm } }).success).toBe(
      true,
    );
  });

  it.each([0, 85, 100, 50.5])('rejects %s km', (radiusKm) => {
    expect(createQuickPickSchema.safeParse({ body: { ...quickPickBody, radiusKm } }).success).toBe(
      false,
    );
  });
});

describe('Quick Pick vehicle preference', () => {
  it('accepts Ride my vehicle without a vehicle-type filter', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, offersRequesterVehicle: true },
      }).success,
    ).toBe(true);
  });
});

describe('Quick Pick category length', () => {
  it('accepts the full custom support type length available in the app', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, category: 'a'.repeat(150) },
      }).success,
    ).toBe(true);
  });

  it('rejects categories longer than the app allows', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, category: 'a'.repeat(151) },
      }).success,
    ).toBe(false);
  });
});

describe('Quick Pick response time', () => {
  it.each([1, 2, 3, 4, 5])('accepts %i minute(s)', (responseTime) => {
    expect(
      createQuickPickSchema.safeParse({ body: { ...quickPickBody, responseTime } }).success,
    ).toBe(true);
  });

  it.each([0, 6, 8, 21, 1.5])('rejects %s minute(s)', (responseTime) => {
    expect(
      createQuickPickSchema.safeParse({ body: { ...quickPickBody, responseTime } }).success,
    ).toBe(false);
  });
});

describe('scheduled Quick Pick', () => {
  it('rejects a scheduled start', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, scheduledStartAt: '2027-06-21T10:00:00.000Z' },
      }).success,
    ).toBe(false);
  });

  it('rejects a malformed scheduled start', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, scheduledStartAt: 'tomorrow morning' },
      }).success,
    ).toBe(false);
  });
});

describe('Quick Pick demographic filters', () => {
  it('accepts gender, an age range, and multiple languages', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: {
          ...quickPickBody,
          gender: 'female',
          minimumAge: 25,
          maximumAge: 40,
          languages: ['English', 'Hindi'],
        },
      }).success,
    ).toBe(true);
  });

  it('rejects a reversed age range', () => {
    expect(
      createQuickPickSchema.safeParse({
        body: { ...quickPickBody, minimumAge: 50, maximumAge: 30 },
      }).success,
    ).toBe(false);
  });
});

describe('supporter travel mode', () => {
  it.each(['car', 'bike', 'walking', 'public_transport'])('accepts %s', (supporterTravelMode) => {
    expect(
      updateRequestStatusSchema.safeParse({
        body: { status: 'confirmed', supporterTravelMode },
      }).success,
    ).toBe(true);
  });

  it('rejects an unknown mode', () => {
    expect(
      updateRequestStatusSchema.safeParse({
        body: { status: 'confirmed', supporterTravelMode: 'plane' },
      }).success,
    ).toBe(false);
  });
});
