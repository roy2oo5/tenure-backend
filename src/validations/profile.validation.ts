import { z } from 'zod';
import { AGE_RESTRICTION_MESSAGE, isAgeAllowed } from '../utils/age-restriction';

const stringArray = z.array(z.string().min(1)).optional().nullable();
const MAX_HOURLY_RATE = 1199;
const MIN_SUPPORT_AMOUNT = 5;
const MAX_ABOUT_CHARACTERS = 50;
const nullableNumber = (schema: z.ZodNumber) =>
  z.preprocess((arg) => {
    if (arg === null || arg === undefined || arg === '') {
      return null;
    }
    return typeof arg === 'string' ? Number(arg) : arg;
  }, schema.optional().nullable());

export const createProfileSchema = z.object({
  body: z.object({
    profilePhoto: z.string().optional().nullable(),
    fullName: z
      .string()
      .min(1, 'Full name is required')
      .max(20, 'Full name must be 20 characters or fewer'),
    dob: z.preprocess(
      (arg) => (typeof arg === 'string' ? new Date(arg) : arg),
      z
        .date({
          required_error: 'Date of birth is required',
          invalid_type_error: 'Invalid date of birth format',
        })
        .refine(isAgeAllowed, AGE_RESTRICTION_MESSAGE),
    ),
    gender: z.string().min(1, 'Gender is required'),
    location: z.string().optional().nullable(),
    country: z.string().optional().nullable(),
    state: z.string().optional().nullable(),
    district: z.string().optional().nullable(),
    pinCode: z.string().optional().nullable(),
    latitude: nullableNumber(z.number().min(-90).max(90)),
    longitude: nullableNumber(z.number().min(-180).max(180)),
    languages: z
      .array(z.string().min(1, 'Language cannot be empty'))
      .min(1, 'At least one language is required'),
    categories: z.array(z.string().min(1, 'Category name cannot be empty')).optional().nullable(),
    hourlyRate: z.preprocess(
      (arg) => {
        if (arg === null || arg === undefined || arg === '') {
          return null;
        }
        return typeof arg === 'string' ? Number(arg) : arg;
      },
      z
        .number()
        .max(MAX_HOURLY_RATE, `Hourly rate must be ${MAX_HOURLY_RATE} or less`)
        .refine(
          (value) => value === 0 || value >= MIN_SUPPORT_AMOUNT,
          `Hourly rate must be 0 or at least ${MIN_SUPPORT_AMOUNT}`,
        )
        .optional()
        .nullable(),
    ),
    categoryRates: z
      .record(
        z.coerce
          .number()
          .min(MIN_SUPPORT_AMOUNT, `Category rate must be at least ${MIN_SUPPORT_AMOUNT}`)
          .max(MAX_HOURLY_RATE, `Category rate must be ${MAX_HOURLY_RATE} or less`),
      )
      .optional()
      .nullable(),
    about: z
      .string()
      .max(MAX_ABOUT_CHARACTERS, `About must be ${MAX_ABOUT_CHARACTERS} characters or fewer`)
      .optional()
      .nullable(),
    vibes: stringArray,
    professions: stringArray,
    qualification: z.string().optional().nullable(),
    bloodGroup: z.string().optional().nullable(),
    vehicles: stringArray,
    canRideBike: z.boolean().optional().nullable(),
    willingRequesterBike: z.boolean().optional().nullable(),
    canDriveCar: z.boolean().optional().nullable(),
    willingRequesterCar: z.boolean().optional().nullable(),
    interests: stringArray,
    availableDays: stringArray,
    availableTimeRange: z.string().optional().nullable(),
    weeklyAvailability: z
      .record(
        z.object({
          start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        }),
      )
      .optional()
      .nullable(),
    bestTime: z.string().optional().nullable(),
    comfortPreferredPlaces: z.string().optional().nullable(),
    comfortTravelRange: z.string().optional().nullable(),
    comfortWith: z.string().optional().nullable(),
    comfortNotWith: z.string().optional().nullable(),
    gallery: stringArray,
    livePhotoUrl: z.string().optional().nullable(),
    instagram: z.string().optional().nullable(),
    facebook: z.string().optional().nullable(),
    youtube: z.string().optional().nullable(),
    website: z.string().optional().nullable(),
    contactEmail: z
      .string()
      .trim()
      .email('Enter a valid contact email')
      .max(254)
      .optional()
      .nullable(),
    whatsappUsername: z.string().trim().max(80).optional().nullable(),
    whatsappNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{10,15}$/, 'Enter a valid WhatsApp number')
      .optional()
      .nullable(),
    instantAvailable: z.boolean().optional(),
    instantAvailableUntil: z.preprocess((arg) => {
      if (arg === null || arg === undefined || arg === '') {
        return null;
      }
      return typeof arg === 'string' ? new Date(arg) : arg;
    }, z.date().optional().nullable()),
    instantCategories: stringArray,
    instantNote: z.string().optional().nullable(),
    profileVisibility: z.boolean().optional(),
    notifyRequests: z.boolean().optional(),
    notifyChat: z.boolean().optional(),
    notifyReminders: z.boolean().optional(),
    emergencyName: z.string().optional().nullable(),
    emergencyPhone: z.string().optional().nullable(),
    emergencyRelation: z.string().optional().nullable(),
    upiIds: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/, 'Enter a valid UPI ID'),
      )
      .max(2, 'You can add up to 2 UPI IDs')
      .optional()
      .nullable(),
    defaultUpiId: z.string().trim().optional().nullable(),
  }),
});

export const updateProfilePrivacySchema = z.object({
  body: z
    .object({
      showDistanceAndArea: z.boolean().optional(),
      showGenderWiseRatings: z.boolean().optional(),
    })
    .refine(
      (value) =>
        value.showDistanceAndArea !== undefined || value.showGenderWiseRatings !== undefined,
      { message: 'At least one privacy setting is required' },
    ),
});

export const verifyAadhaarSchema = z.object({
  body: z.object({
    aadhaarNumber: z
      .string()
      .transform((value) => value.replace(/\s+/g, ''))
      .pipe(z.string().regex(/^\d{12}$/, 'Enter a valid 12-digit Aadhaar number')),
    fullName: z.string().min(1, 'Full name is required'),
    dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be in YYYY-MM-DD format'),
  }),
});

const optionalImageDetail = (max: number) => z.string().trim().max(max).nullable().optional();

export const storeAadhaarImageDetailsSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Aadhaar name is required').max(100),
    dob: z
      .string()
      .trim()
      .regex(
        /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})$/,
        'A valid Aadhaar DOB is required',
      ),
    gender: z.string().trim().min(1, 'Aadhaar gender is required').max(32),
    maskedAadhaar: z
      .string()
      .trim()
      .max(32)
      .refine((value) => /\d{4}$/.test(value), 'A masked Aadhaar number is required'),
    address: optionalImageDetail(500),
  }),
});

export const routeOptionsSchema = z.object({
  body: z.object({
    originLatitude: z.number().finite().min(-90).max(90),
    originLongitude: z.number().finite().min(-180).max(180),
    destinationLatitude: z.number().finite().min(-90).max(90),
    destinationLongitude: z.number().finite().min(-180).max(180),
  }),
});
