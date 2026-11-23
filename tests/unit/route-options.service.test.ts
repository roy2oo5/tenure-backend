import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/env', () => ({
  env: { GOOGLE_ROUTES_API_KEY: 'test-key' },
}));

import { RouteOptionsService } from '../../src/services/route-options.service';

describe('RouteOptionsService', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns distance and duration for every supported travel mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        routes: [
          {
            distanceMeters: 2976,
            duration: '333s',
            localizedValues: {
              distance: { text: '3.0 km' },
              duration: { text: '6 mins' },
            },
            polyline: { encodedPolyline: 'encoded' },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await RouteOptionsService.calculate(
      { latitude: 12.9141, longitude: 74.856 },
      { latitude: 12.925, longitude: 74.87 },
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(result.car).toEqual({
      distanceText: '3.0 km',
      distanceMeters: 2976,
      durationText: '6 mins',
      encodedPolyline: 'encoded',
    });
    expect(result.bike?.durationText).toBe('6 mins');
    expect(result.walking?.durationText).toBe('6 mins');
    expect(result.transit?.durationText).toBe('6 mins');
  });
});
