import { PlatformSettings, Prisma } from '@prisma/client';
import { platformPrisma } from '../config/database';

export interface AppStatus {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  minIosVersion: string;
  minAndroidVersion: string;
  forceUpdate: boolean;
  requireAadhaar: boolean;
  requireLivePhoto: boolean;
}

const CACHE_TTL_MS = 5_000;
let cachedStatus: AppStatus | null = null;
let cachedAt = 0;
let inFlight: Promise<AppStatus> | null = null;
let settingsRevision = 0;

const toAppStatus = (settings: PlatformSettings): AppStatus => ({
  maintenanceMode: settings.maintenanceMode,
  maintenanceMessage: settings.maintenanceMessage,
  minIosVersion: settings.minIosVersion,
  minAndroidVersion: settings.minAndroidVersion,
  forceUpdate: settings.forceUpdate,
  requireAadhaar: settings.requireAadhaar,
  requireLivePhoto: settings.requireLivePhoto,
});

export const updateAppStatus = async (changes: Prisma.PlatformSettingsUpdateInput) => {
  const settings = await platformPrisma.platformSettings.update({
    where: { id: 1 },
    data: changes,
  });
  settingsRevision++;
  cachedStatus = toAppStatus(settings);
  cachedAt = Date.now();
  return cachedStatus;
};

export const getAppStatus = async (forceRefresh = false): Promise<AppStatus> => {
  if (!forceRefresh && cachedStatus && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedStatus;
  }
  if (!inFlight) {
    const revision = settingsRevision;
    inFlight = platformPrisma.platformSettings
      .findUniqueOrThrow({ where: { id: 1 } })
      .then((settings) => {
        const status = toAppStatus(settings);
        if (revision !== settingsRevision && cachedStatus) return cachedStatus;
        cachedStatus = status;
        cachedAt = Date.now();
        return status;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
};

export const getMaintenanceStatusForApi = async (forceRefresh = false) => {
  try {
    return await getAppStatus(forceRefresh);
  } catch (error) {
    if (cachedStatus) return cachedStatus;
    throw error;
  }
};
