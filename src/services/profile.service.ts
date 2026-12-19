import { prisma } from '../config/database';
import { profileAcceptsSupportBasedRequests } from '../constants/mate-categories';
import { Prisma, Profile, RequestStatus, SessionStatus } from '@prisma/client';
import { generateUniqueTenureId } from '../utils/tenure-id';
import { AppError } from '../utils/app-error';
import { enforceAgeRestriction } from '../utils/age-restriction';
import { sendGlobalToAll } from './websocket.service';
import { scheduleReadyNowProfileExpiration } from './ready-now-profile-expiration.service';
import {
  processAadhaarSecureQR,
  AadhaarDemographics,
  matchAadhaarDemographics,
} from '../utils/aadhaar-qr';

export type ProfileUpsertInput = {
  profilePhoto?: string | null;
  fullName: string;
  dob: Date;
  gender: string;
  location?: string | null;
  country?: string | null;
  state?: string | null;
  district?: string | null;
  pinCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  languages: string[];
  categories?: string[] | null;
  hourlyRate?: number | null;
  categoryRates?: Record<string, number> | null;
  about?: string | null;
  vibes?: string[] | null;
  professions?: string[] | null;
  qualification?: string | null;
  bloodGroup?: string | null;
  vehicles?: string[] | null;
  canRideBike?: boolean | null;
  willingRequesterBike?: boolean | null;
  canDriveCar?: boolean | null;
  willingRequesterCar?: boolean | null;
  interests?: string[] | null;
  availableDays?: string[] | null;
  availableTimeRange?: string | null;
  weeklyAvailability?: Record<string, { start: string; end: string }> | null;
  bestTime?: string | null;
  comfortPreferredPlaces?: string | null;
  comfortTravelRange?: string | null;
  comfortWith?: string | null;
  comfortNotWith?: string | null;
  gallery?: string[] | null;
  livePhotoUrl?: string | null;
  instagram?: string | null;
  facebook?: string | null;
  youtube?: string | null;
  website?: string | null;
  contactEmail?: string | null;
  whatsappUsername?: string | null;
  whatsappNumber?: string | null;
  instantAvailable?: boolean;
  instantAvailableUntil?: Date | null;
  instantCategories?: string[] | null;
  instantNote?: string | null;
  profileVisibility?: boolean;
  showDistanceAndArea?: boolean;
  showGenderWiseRatings?: boolean;
  notifyRequests?: boolean;
  notifyChat?: boolean;
  notifyReminders?: boolean;
  emergencyName?: string | null;
  emergencyPhone?: string | null;
  emergencyRelation?: string | null;
  upiIds?: string[] | null;
  defaultUpiId?: string | null;
};

export type AadhaarImageDetailsInput = {
  name?: string | null;
  dob?: string | null;
  gender?: string | null;
  maskedAadhaar?: string | null;
  address?: string | null;
};

function parseAadhaarImageDob(value: string): Date | undefined {
  const parts = value.trim().split(/[-/]/);
  if (parts.length !== 3) return undefined;
  const first = Number(parts[0]);
  const second = Number(parts[1]);
  const third = Number(parts[2]);
  const [year, month, day] =
    parts[0].length === 4 ? [first, second, third] : [third, second, first];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    return undefined;
  }
  return parsed;
}

function normalizedAadhaarGender(value: string | null | undefined): string {
  const normalized = (value ?? '').trim().toLowerCase();
  if (['m', 'male', 'man'].includes(normalized)) return 'male';
  if (['f', 'female', 'woman'].includes(normalized)) return 'female';
  if (['o', 'other'].includes(normalized)) return 'other';
  return normalized;
}

function displayedAadhaarGender(value: string): string {
  const normalized = normalizedAadhaarGender(value);
  if (normalized === 'male') return 'Male';
  if (normalized === 'female') return 'Female';
  if (normalized === 'other') return 'Other';
  return value.trim();
}

function normalizeTimeRange(value?: string | null): string | null {
  if (!value) {
    return null;
  }

  const normalized = value
    .replace(/(?:\u0393\u00c7\u00f4|\u00e2\u20ac\u201c|\u2013|\u2014)/g, '-')
    .replace(/(?:\u0393\u00c7\u00d6|\u00e2\u20ac\u2122|\u2019|\u2018|\u202f|\u00a0)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, ' - ')
    .trim()
    .replace(/\b(am|pm)\b/g, (marker) => marker.toUpperCase());

  return normalized || null;
}

function normalizeCategoryRates(
  categories: string[],
  rates?: Record<string, number> | null,
): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (!rates) {
    return Prisma.JsonNull;
  }

  const selectedCategories = new Set(categories.map((category) => category.trim()).filter(Boolean));
  if (!selectedCategories.size || profileAcceptsSupportBasedRequests(categories)) {
    return Prisma.JsonNull;
  }

  const entries = Object.entries(rates)
    .map(([category, rate]) => [category.trim(), Number(rate)] as const)
    .filter(
      ([category, rate]) => selectedCategories.has(category) && Number.isFinite(rate) && rate > 0,
    );

  if (!entries.length) {
    return Prisma.JsonNull;
  }

  return Object.fromEntries(entries);
}

function maskAadhaar(aadhaarNumber: string): string {
  const digits = aadhaarNumber.replace(/\D/g, '');
  return digits.length >= 4 ? `XXXX XXXX ${digits.slice(-4)}` : 'XXXX XXXX XXXX';
}

export class ProfileService {
  /**
   * Upsert a user profile (create if not exists, update if exists)
   */
  public static async upsertProfile(userId: number, data: ProfileUpsertInput): Promise<Profile> {
    const userRecord = await prisma.user.findUnique({
      where: { id: userId },
      select: { tenureId: true },
    });
    if (userRecord && !userRecord.tenureId) {
      const generated = await generateUniqueTenureId();
      await prisma.user.update({
        where: { id: userId },
        data: { tenureId: generated },
      });
    }

    const existingProfile = await prisma.profile.findUnique({
      where: { userId },
      select: {
        location: true,
        country: true,
        state: true,
        district: true,
        pinCode: true,
        weeklyAvailability: true,
        aadhaarVerified: true,
        aadhaarMasked: true,
        aadhaarName: true,
        dob: true,
        gender: true,
        livePhotoUrl: true,
        instantAvailable: true,
        readyNowEnabled: true,
        instantAvailableUntil: true,
        instantCategories: true,
        instantNote: true,
        profileVisibility: true,
        showDistanceAndArea: true,
        showGenderWiseRatings: true,
        notifyRequests: true,
        notifyChat: true,
        notifyReminders: true,
        emergencyName: true,
        emergencyPhone: true,
        emergencyRelation: true,
        upiIds: true,
        defaultUpiId: true,
        contactEmail: true,
        whatsappUsername: true,
        whatsappNumber: true,
      },
    });

    const effectiveDob =
      existingProfile?.aadhaarVerified && existingProfile.dob ? existingProfile.dob : data.dob;
    enforceAgeRestriction(effectiveDob);

    // Every admitted adult receives the full application experience.
    // Keep the field false for compatibility with the existing database schema.
    const isMinor = false;
    const requestedInstantAvailable =
      data.instantAvailable !== undefined
        ? data.instantAvailable
        : (existingProfile?.instantAvailable ?? false);
    const instantAvailableUntil =
      data.instantAvailableUntil !== undefined
        ? data.instantAvailableUntil
        : (existingProfile?.instantAvailableUntil ?? null);
    const instantCategories =
      data.instantCategories !== undefined
        ? (data.instantCategories ?? [])
        : (existingProfile?.instantCategories ?? []);
    const instantNote =
      data.instantNote !== undefined
        ? data.instantNote?.trim() || null
        : (existingProfile?.instantNote ?? null);

    const profileVisibility =
      data.profileVisibility !== undefined
        ? data.profileVisibility
        : (existingProfile?.profileVisibility ?? true);
    const showDistanceAndArea =
      data.showDistanceAndArea !== undefined
        ? data.showDistanceAndArea
        : (existingProfile?.showDistanceAndArea ?? true);
    const showGenderWiseRatings =
      data.showGenderWiseRatings !== undefined
        ? data.showGenderWiseRatings
        : (existingProfile?.showGenderWiseRatings ?? false);
    const instantAvailable = requestedInstantAvailable;
    const notifyRequests =
      data.notifyRequests !== undefined
        ? data.notifyRequests
        : (existingProfile?.notifyRequests ?? true);
    const notifyChat =
      data.notifyChat !== undefined ? data.notifyChat : (existingProfile?.notifyChat ?? true);
    const notifyReminders =
      data.notifyReminders !== undefined
        ? data.notifyReminders
        : (existingProfile?.notifyReminders ?? true);
    const emergencyName =
      data.emergencyName !== undefined
        ? data.emergencyName?.trim() || null
        : (existingProfile?.emergencyName ?? null);
    const emergencyPhone =
      data.emergencyPhone !== undefined
        ? data.emergencyPhone?.trim() || null
        : (existingProfile?.emergencyPhone ?? null);
    const emergencyRelation =
      data.emergencyRelation !== undefined
        ? data.emergencyRelation?.trim() || null
        : (existingProfile?.emergencyRelation ?? null);
    const upiIds = (data.upiIds ?? existingProfile?.upiIds ?? [])
      .map((value) => value.trim())
      .filter((value, index, values) => value.length > 0 && values.indexOf(value) === index)
      .slice(0, 2);
    const requestedDefaultUpiId = data.defaultUpiId?.trim();
    const defaultUpiId = upiIds.includes(requestedDefaultUpiId ?? '')
      ? requestedDefaultUpiId!
      : upiIds.includes(existingProfile?.defaultUpiId ?? '')
        ? existingProfile!.defaultUpiId
        : (upiIds[0] ?? null);

    const fullWeekDays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
    const fullWeekAvailability = Object.fromEntries(
      fullWeekDays.map((day) => [day, { start: '00:00', end: '23:59' }]),
    );
    const isNewProfile = existingProfile === null;
    const incomingAvailabilityIsEmpty =
      !data.availableDays?.length &&
      (!data.weeklyAvailability || Object.keys(data.weeklyAvailability).length === 0);
    const useDefaultAvailability = isNewProfile && incomingAvailabilityIsEmpty;
    const hasTwoWheeler = (data.vehicles ?? []).some((vehicle) =>
      ['bike', 'scooter', 'scooty'].includes(vehicle.trim().toLowerCase()),
    );

    const formattedData = {
      profilePhoto: data.profilePhoto ?? null,
      fullName: data.fullName,
      dob: effectiveDob,
      isMinor,
      gender:
        existingProfile?.aadhaarVerified && existingProfile.gender
          ? existingProfile.gender
          : data.gender,
      location:
        data.location !== undefined
          ? data.location?.trim() || null
          : (existingProfile?.location ?? null),
      country: data.country?.trim() || existingProfile?.country || '',
      state: data.state?.trim() || existingProfile?.state || '',
      district: data.district?.trim() || existingProfile?.district || '',
      pinCode: data.pinCode?.trim() || existingProfile?.pinCode || '',
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      languages: data.languages,
      categories: data.categories ?? [],
      hourlyRate: data.hourlyRate !== undefined ? data.hourlyRate : null,
      categoryRates: normalizeCategoryRates(data.categories ?? [], data.categoryRates),
      about: data.about ?? null,
      vibes: data.vibes ?? [],
      professions: data.professions ?? [],
      qualification: data.qualification?.trim() || null,
      bloodGroup: data.bloodGroup?.trim() || null,
      vehicles: data.vehicles ?? [],
      canRideBike: hasTwoWheeler ? (data.canRideBike ?? null) : null,
      willingRequesterBike: hasTwoWheeler ? (data.willingRequesterBike ?? null) : null,
      canDriveCar: data.vehicles?.includes('car') ? (data.canDriveCar ?? null) : null,
      willingRequesterCar: data.vehicles?.includes('car')
        ? (data.willingRequesterCar ?? null)
        : null,
      interests: data.interests ?? [],
      availableDays: useDefaultAvailability ? fullWeekDays : (data.availableDays ?? []),
      availableTimeRange: useDefaultAvailability
        ? '00:00 - 23:59'
        : normalizeTimeRange(data.availableTimeRange),
      weeklyAvailability: useDefaultAvailability
        ? fullWeekAvailability
        : data.weeklyAvailability === undefined
          ? (existingProfile?.weeklyAvailability ?? Prisma.JsonNull)
          : (data.weeklyAvailability ?? Prisma.JsonNull),
      bestTime: data.bestTime ?? null,
      comfortPreferredPlaces: data.comfortPreferredPlaces ?? null,
      comfortTravelRange: data.comfortTravelRange ?? null,
      comfortWith: data.comfortWith ?? null,
      comfortNotWith: data.comfortNotWith ?? null,
      aadhaarVerified: existingProfile?.aadhaarVerified ?? false,
      aadhaarMasked: existingProfile?.aadhaarMasked ?? null,
      aadhaarName: existingProfile?.aadhaarName ?? null,
      gallery: data.gallery ?? [],
      livePhotoUrl:
        data.livePhotoUrl !== undefined
          ? data.livePhotoUrl?.trim() || null
          : (existingProfile?.livePhotoUrl ?? null),
      instagram: data.instagram ?? null,
      facebook: data.facebook ?? null,
      youtube: data.youtube ?? null,
      website: data.website ?? null,
      contactEmail:
        data.contactEmail !== undefined
          ? data.contactEmail?.trim().toLowerCase() || null
          : (existingProfile?.contactEmail ?? null),
      whatsappUsername:
        data.whatsappUsername !== undefined
          ? data.whatsappUsername?.trim() || null
          : (existingProfile?.whatsappUsername ?? null),
      whatsappNumber:
        data.whatsappNumber !== undefined
          ? data.whatsappNumber?.trim() || null
          : (existingProfile?.whatsappNumber ?? null),
      instantAvailable,
      readyNowEnabled:
        data.instantAvailable !== undefined
          ? data.instantAvailable
          : (existingProfile?.readyNowEnabled ?? false),
      instantAvailableUntil: instantAvailable ? instantAvailableUntil : null,
      instantCategories: instantAvailable ? instantCategories : [],
      instantNote: instantAvailable ? instantNote : null,
      profileVisibility,
      showDistanceAndArea,
      showGenderWiseRatings,
      notifyRequests,
      notifyChat,
      notifyReminders,
      emergencyName,
      emergencyPhone,
      emergencyRelation,
      upiIds,
      defaultUpiId,
    };

    const profile = await prisma.profile.upsert({
      where: { userId },
      update: formattedData,
      create: {
        userId,
        ...formattedData,
      },
    });

    const instantFieldsTouched =
      data.instantAvailable !== undefined ||
      data.instantAvailableUntil !== undefined ||
      data.instantCategories !== undefined ||
      data.instantNote !== undefined ||
      data.profileVisibility !== undefined;

    if (instantFieldsTouched) {
      sendGlobalToAll({
        event: 'instants_updated',
        userId,
        instantAvailable: profile.instantAvailable,
      });
    }

    return profile;
  }

  public static async updatePrivacySettings(
    userId: number,
    data: { showDistanceAndArea?: boolean; showGenderWiseRatings?: boolean },
  ): Promise<Profile> {
    const existing = await prisma.profile.findUnique({ where: { userId } });
    if (!existing) {
      throw new AppError('Profile not found for this user.', 404);
    }
    return prisma.profile.update({
      where: { userId },
      data: {
        ...(data.showDistanceAndArea !== undefined
          ? { showDistanceAndArea: data.showDistanceAndArea }
          : {}),
        ...(data.showGenderWiseRatings !== undefined
          ? { showGenderWiseRatings: data.showGenderWiseRatings }
          : {}),
      },
    });
  }

  /**
   * Get a user profile by user ID
   */
  public static async getProfile(userId: number): Promise<Profile | null> {
    return prisma.profile.findUnique({
      where: { userId },
    });
  }

  public static async verifyAadhaar(
    userId: number,
    data: { aadhaarNumber: string; fullName: string; dob: string },
  ): Promise<{ profile: Profile | null; matchType: string; message: string }> {
    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) {
      throw new AppError('Profile not found for this user.', 404);
    }
    const digits = data.aadhaarNumber.replace(/\D/g, '');
    if (!/^\d{12}$/.test(digits)) {
      throw new AppError('Enter a valid 12-digit Aadhaar number.', 400);
    }
    const updatedProfile = await prisma.profile.update({
      where: { userId },
      data: {
        aadhaarVerified: true,
        aadhaarMasked: maskAadhaar(digits),
        aadhaarVerificationMethod: 'manual',
      },
    });
    return {
      profile: updatedProfile,
      matchType: 'full_match',
      message: 'Demo verification successful',
    };
  }

  public static async verifyAadhaarQR(
    userId: number,
    qrBuffer: Buffer,
    uidaiPublicKeyPem?: string,
  ): Promise<{
    profile: Profile;
    demographics: AadhaarDemographics;
    isValidSignature: boolean;
    matchType: string;
    message: string;
  }> {
    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) {
      throw new AppError('Profile not found for this user.', 404);
    }

    const result = processAadhaarSecureQR(qrBuffer, uidaiPublicKeyPem);
    if (!result.isValid || !result.data) {
      throw new AppError(
        `Aadhaar QR Verification failed: ${result.error || 'Invalid QR payload'}`,
        400,
      );
    }

    const demographics = result.data;

    // Match extracted Aadhaar details against logged in user profile
    const match = matchAadhaarDemographics(demographics, {
      fullName: profile.fullName,
      dob: profile.dob,
      gender: profile.gender,
    });

    if (match.matchType === 'mismatch') {
      throw new AppError(
        `Aadhaar details do not match user profile. Aadhaar Name: "${demographics.name}", Profile Name: "${profile.fullName}".`,
        400,
      );
    }

    const refId = demographics.referenceId || '000000000000';
    const digits = refId.replace(/\D/g, '');
    const maskedAadhaar = maskAadhaar(digits);

    const updatedProfile = await prisma.profile.update({
      where: { userId },
      data: {
        aadhaarVerified: true,
        aadhaarMasked: maskedAadhaar,
        aadhaarVerificationMethod: 'aadhaar_qr',
      },
    });

    return {
      profile: updatedProfile,
      demographics,
      isValidSignature: true,
      matchType: match.matchType,
      message: match.message,
    };
  }

  public static async storeAadhaarImageDetails(
    userId: number,
    input: AadhaarImageDetailsInput,
  ): Promise<{
    profile: Profile;
    details: Prisma.JsonObject;
    updatedFields: string[];
    message: string;
  }> {
    const existing = await prisma.profile.findUnique({ where: { userId } });
    if (!existing) {
      throw new AppError('Profile not found for this user.', 404);
    }
    const aadhaarName = input.name?.trim();
    const aadhaarDob = input.dob?.trim();
    const aadhaarGender = input.gender?.trim();
    const aadhaarMasked = input.maskedAadhaar?.trim();
    if (!aadhaarName || !aadhaarDob || !aadhaarGender || !aadhaarMasked) {
      throw new AppError(
        'Name, DOB, gender, and masked Aadhaar number are required for verification.',
        400,
      );
    }
    const parsedDob = parseAadhaarImageDob(aadhaarDob);
    if (!parsedDob) {
      throw new AppError('The DigiLocker Aadhaar image contains an invalid DOB.', 400);
    }
    enforceAgeRestriction(parsedDob);
    const verifiedGender = displayedAadhaarGender(aadhaarGender);
    const dobChanged = !existing.dob || existing.dob.getTime() !== parsedDob.getTime();
    const genderChanged =
      normalizedAadhaarGender(existing.gender) !== normalizedAadhaarGender(verifiedGender);
    const nameChanged =
      (existing.fullName ?? '').trim() !== aadhaarName;
    const details: Prisma.JsonObject = {
      name: aadhaarName,
      dob: aadhaarDob,
      gender: aadhaarGender,
      maskedAadhaar: aadhaarMasked,
      ...(input.address?.trim() ? { address: input.address.trim() } : {}),
      scannedAt: new Date().toISOString(),
      source: 'digilocker_image_ocr',
      verified: true,
    };
    const profile = await prisma.profile.update({
      where: { userId },
      data: {
        aadhaarImageDetails: details,
        aadhaarVerified: true,
        aadhaarMasked,
        aadhaarName,
        aadhaarAddress: input.address?.trim() || null,
        aadhaarVerificationMethod: 'digilocker',
        ...(nameChanged ? { fullName: aadhaarName } : {}),
        ...(dobChanged ? { dob: parsedDob } : {}),
        ...(genderChanged ? { gender: verifiedGender } : {}),
      },
    });
    return {
      profile,
      details,
      updatedFields: [
        nameChanged ? 'fullName' : null,
        dobChanged ? 'dob' : null,
        genderChanged ? 'gender' : null,
      ].filter((field): field is string => field !== null),
      message: 'Aadhaar verified successfully using the DigiLocker image.',
    };
  }

  /**
   * Update profile photo for a user
   */
  public static async updateProfilePhoto(userId: number, photoUrl: string): Promise<Profile> {
    const existingProfile = await prisma.profile.findUnique({ where: { userId } });
    if (!existingProfile) {
      return prisma.profile.create({
        data: {
          userId,
          fullName: 'User',
          country: '',
          state: '',
          district: '',
          pinCode: '',
          languages: [],
          profilePhoto: photoUrl,
        },
      });
    }

    return prisma.profile.update({
      where: { userId },
      data: { profilePhoto: photoUrl },
    });
  }

  /**
   * Add a photo to the user's gallery
   */
  public static async addGalleryPhoto(userId: number, photoUrl: string): Promise<Profile> {
    const existingProfile = await prisma.profile.findUnique({ where: { userId } });
    if (!existingProfile) {
      return prisma.profile.create({
        data: {
          userId,
          fullName: 'User',
          country: '',
          state: '',
          district: '',
          pinCode: '',
          languages: [],
          gallery: [photoUrl],
        },
      });
    }

    return prisma.profile.update({
      where: { userId },
      data: {
        gallery: {
          push: photoUrl,
        },
      },
    });
  }

  public static async setLivePhoto(userId: number, photoUrl: string): Promise<Profile> {
    const existingProfile = await prisma.profile.findUnique({ where: { userId } });
    if (!existingProfile) {
      return prisma.profile.create({
        data: {
          userId,
          fullName: 'User',
          country: '',
          state: '',
          district: '',
          pinCode: '',
          languages: [],
          livePhotoUrl: photoUrl,
        },
      });
    }
    return prisma.profile.update({
      where: { userId },
      data: { livePhotoUrl: photoUrl },
    });
  }

  /**
   * Update coordinates for a user profile
   */
  public static async updateLocation(
    userId: number,
    location: { latitude: number; longitude: number; location?: string },
  ): Promise<Profile> {
    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) {
      throw new AppError('Profile not found', 404);
    }
    return prisma.profile.update({
      where: { userId },
      data: {
        latitude: location.latitude,
        longitude: location.longitude,
        ...(location.location !== undefined ? { location: location.location.trim() || null } : {}),
      },
    });
  }

  public static async clearLocation(userId: number): Promise<Profile> {
    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) {
      throw new AppError('Profile not found', 404);
    }
    return prisma.profile.update({
      where: { userId },
      data: { latitude: null, longitude: null },
    });
  }

  public static async updateReadyNow(
    userId: number,
    data: {
      instantAvailable: boolean;
      latitude?: number;
      longitude?: number;
      timezoneOffsetMinutes?: number;
    },
  ): Promise<Profile> {
    const existing = await prisma.profile.findUnique({ where: { userId } });
    if (!existing) {
      throw new AppError('Profile not found', 404);
    }
    const latitude = data.latitude ?? existing.latitude;
    const longitude = data.longitude ?? existing.longitude;
    let instantAvailableUntil: Date | null = null;
    if (data.instantAvailable && (latitude == null || longitude == null)) {
      throw new AppError('Location is required to enable Ready Now', 400);
    }
    if (data.instantAvailable) {
      const offsetMs = (data.timezoneOffsetMinutes ?? 0) * 60 * 1000;
      const localNow = new Date(Date.now() + offsetMs);
      const start = new Date(
        Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) -
          offsetMs,
      );
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      instantAvailableUntil = end;
      const scheduledMeeting = await prisma.request.findFirst({
        where: {
          status: RequestStatus.CONFIRMED,
          instantBooking: false,
          fromDateTime: {
            gte: start,
            lt: end,
          },
          OR: [{ senderId: userId }, { receiverId: userId }],
          AND: [
            {
              OR: [
                { session: null },
                { session: { is: { status: { not: SessionStatus.ENDED } } } },
              ],
            },
          ],
        },
        select: { id: true },
      });
      if (scheduledMeeting) {
        throw new AppError(
          'Ready Now is unavailable on a date that already has a scheduled meet.',
          409,
        );
      }
    }
    const profile = await prisma.profile.update({
      where: { userId },
      data: {
        instantAvailable: data.instantAvailable,
        readyNowEnabled: data.instantAvailable,
        instantAvailableUntil,
        instantCategories: data.instantAvailable ? existing.instantCategories : [],
        instantNote: data.instantAvailable ? existing.instantNote : null,
        ...(data.latitude !== undefined ? { latitude } : {}),
        ...(data.longitude !== undefined ? { longitude } : {}),
      },
    });
    sendGlobalToAll({
      event: 'instants_updated',
      userId,
      instantAvailable: profile.instantAvailable,
    });
    if (instantAvailableUntil) {
      scheduleReadyNowProfileExpiration(instantAvailableUntil);
    }
    return profile;
  }
}
