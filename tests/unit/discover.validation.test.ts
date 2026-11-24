import { discoverSearchSchema } from '@/validations/discover.validation';

describe('discover radius validation', () => {
  it('accepts an omitted radius and the 100 km discovery radius', () => {
    expect(discoverSearchSchema.safeParse({ query: {} }).success).toBe(true);

    const parsed = discoverSearchSchema.safeParse({ query: { radiusKm: '100' } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.query.radiusKm).toBe(100);
  });

  it.each(['0', '101', 'invalid'])('rejects radius %s', (radiusKm) => {
    expect(discoverSearchSchema.safeParse({ query: { radiusKm } }).success).toBe(false);
  });
});

describe('discover vehicle preference validation', () => {
  it('preserves the selected vehicle preferences for the discover controller', () => {
    const parsed = discoverSearchSchema.safeParse({
      query: {
        requiredVehicleTypes: 'two_wheeler,four_wheeler',
        drivingVehicleType: 'four_wheeler',
      },
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.query.requiredVehicleTypes).toEqual(['two_wheeler', 'four_wheeler']);
    expect(parsed.data.query.drivingVehicleType).toBe('four_wheeler');
  });

  it.each([{ requiredVehicleTypes: 'truck' }, { drivingVehicleType: 'truck' }])(
    'rejects unsupported vehicle preferences: %o',
    (query) => {
      expect(discoverSearchSchema.safeParse({ query }).success).toBe(false);
    },
  );
});
