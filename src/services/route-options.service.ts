import { env } from '../config/env';
import { logger } from '../utils/logger';

export type RouteOption = {
  distanceText: string;
  distanceMeters: number;
  durationText: string | null;
  encodedPolyline: string | null;
};

export type RouteOptions = Record<'car' | 'bike' | 'walking' | 'transit', RouteOption | null>;

const googleModes = {
  car: 'DRIVE',
  bike: 'TWO_WHEELER',
  walking: 'WALK',
  transit: 'TRANSIT',
} as const;

function durationSeconds(value: unknown): number | null {
  const raw = value?.toString().trim() ?? '';
  if (!raw.endsWith('s')) return null;
  const seconds = Number.parseFloat(raw.slice(0, -1));
  return Number.isFinite(seconds) ? Math.round(seconds) : null;
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  const kilometres = meters / 1000;
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours} hr` : `${hours} hr ${remainder} min`;
}

async function fetchRouteOption(
  mode: keyof typeof googleModes,
  origin: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
): Promise<RouteOption | null> {
  if (!env.GOOGLE_ROUTES_API_KEY) return null;
  try {
    const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_ROUTES_API_KEY,
        'X-Goog-FieldMask': [
          'routes.distanceMeters',
          'routes.duration',
          'routes.localizedValues.distance.text',
          'routes.localizedValues.duration.text',
          'routes.polyline.encodedPolyline',
        ].join(','),
      },
      body: JSON.stringify({
        origin: { location: { latLng: origin } },
        destination: { location: { latLng: destination } },
        travelMode: googleModes[mode],
        ...(mode === 'car' ? { routingPreference: 'TRAFFIC_AWARE_OPTIMAL' } : {}),
        computeAlternativeRoutes: false,
        languageCode: 'en-IN',
        units: 'METRIC',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      logger.warn(`Google route option failed: mode=${mode}, status=${response.status}`);
      return null;
    }
    const payload = (await response.json()) as { routes?: Array<Record<string, unknown>> };
    const route = payload.routes?.[0];
    const meters = Number(route?.distanceMeters);
    if (!Number.isFinite(meters) || meters < 0) return null;
    const localized = route?.localizedValues as Record<string, unknown> | undefined;
    const localizedDistance = localized?.distance as Record<string, unknown> | undefined;
    const localizedDuration = localized?.duration as Record<string, unknown> | undefined;
    const seconds = durationSeconds(route?.duration);
    const polyline = route?.polyline as Record<string, unknown> | undefined;
    return {
      distanceText:
        localizedDistance?.text?.toString().trim() || formatDistance(Math.round(meters)),
      distanceMeters: Math.round(meters),
      durationText:
        localizedDuration?.text?.toString().trim() ||
        (seconds == null ? null : formatDuration(seconds)),
      encodedPolyline: polyline?.encodedPolyline?.toString() ?? null,
    };
  } catch (error) {
    logger.warn(`Google route option failed: mode=${mode}, error=${String(error)}`);
    return null;
  }
}

export class RouteOptionsService {
  public static async calculate(
    origin: { latitude: number; longitude: number },
    destination: { latitude: number; longitude: number },
  ): Promise<RouteOptions> {
    const modes = Object.keys(googleModes) as Array<keyof typeof googleModes>;
    const entries = await Promise.all(
      modes.map(async (mode) => [mode, await fetchRouteOption(mode, origin, destination)] as const),
    );
    return Object.fromEntries(entries) as RouteOptions;
  }
}
