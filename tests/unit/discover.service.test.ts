import { DiscoverService } from '@/services/discover.service';
import { prisma } from '@/config/database';

vi.mock('@/config/database', () => ({
  prisma: {
    profile: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    block: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    savedMate: {
      findMany: vi.fn().mockResolvedValue([]),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    session: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    request: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    authSession: {
      findFirst: vi.fn().mockResolvedValue({ id: 'active-session' }),
    },
  },
}));

describe('DiscoverService', () => {
  beforeEach(() => {
    (prisma.request.findMany as any).mockResolvedValue([]);
    (prisma.authSession.findFirst as any).mockResolvedValue({ id: 'active-session' });
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('limits private profiles to the active Ready Now surface', async () => {
    const expiry = new Date(Date.now() + 60 * 60 * 1000);
    const privateProfile = {
      userId: 9,
      fullName: 'Ready User',
      profileVisibility: false,
      readyNowEnabled: true,
      instantAvailable: true,
      instantAvailableUntil: expiry,
      profilePhoto: null,
      district: 'Bangalore',
      state: 'Karnataka',
      gender: 'Woman',
      dob: new Date('1998-01-01'),
      categories: [],
      hourlyRate: null,
      categoryRates: {},
      languages: ['English'],
      about: 'Ready now',
      availableDays: [],
      availableTimeRange: null,
      bestTime: null,
      aadhaarVerified: false,
      gallery: [],
      instagram: null,
      facebook: null,
      youtube: null,
      website: null,
      instantCategories: [],
      instantNote: null,
      user: {
        isActive: true,
        tenureId: 'RD123',
        email: 'ready@example.com',
        phone: '9999999993',
      },
    };
    (prisma.profile.findMany as any).mockResolvedValue([privateProfile]);
    (prisma.profile.findUnique as any).mockResolvedValue(privateProfile);

    const readyMates = await DiscoverService.getInstantMates(2, {});
    expect(readyMates).toHaveLength(1);
    expect(prisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          instantAvailable: true,
          readyNowEnabled: true,
          instantAvailableUntil: { gt: expect.any(Date) },
        }),
      }),
    );
    expect((prisma.profile.findMany as any).mock.calls[0][0].where).not.toHaveProperty(
      'profileVisibility',
    );

    await DiscoverService.searchMates(2, {});
    expect((prisma.profile.findMany as any).mock.calls[1][0].where).toHaveProperty(
      'profileVisibility',
      true,
    );
    expect(await DiscoverService.getMatePublicProfile(2, 9)).not.toBeNull();

    (prisma.profile.findUnique as any).mockResolvedValue({
      ...privateProfile,
      instantAvailable: false,
    });
    expect(await DiscoverService.getMatePublicProfile(2, 9)).toBeNull();
  });

  it('only lists users with an active login session', async () => {
    (prisma.profile.findMany as any).mockResolvedValue([]);

    await DiscoverService.searchMates(1, {});
    await DiscoverService.getInstantMates(1, {});
    (prisma.savedMate.findMany as any).mockResolvedValue([{ mateUserId: 2 }]);
    await DiscoverService.listSavedMates(1, {});

    for (const call of (prisma.profile.findMany as any).mock.calls) {
      expect(call[0].where.user).toEqual({
        isActive: true,
        authSessions: {
          some: {
            revokedAt: null,
            expiresAt: { gt: expect.any(Date) },
          },
        },
      });
    }
  });

  it('does not open a logged-out user profile', async () => {
    (prisma.profile.findUnique as any).mockResolvedValue({
      userId: 9,
      fullName: 'Logged Out User',
      profileVisibility: true,
      profilePhoto: 'https://example.com/profile.jpg',
      categories: ['Shopping Support'],
      isMinor: false,
      user: { isActive: true },
    });
    (prisma.authSession.findFirst as any).mockResolvedValue(null);

    await expect(DiscoverService.getMatePublicProfile(1, 9)).resolves.toBeNull();
  });

  it('hides location data and gender rating breakdown independently', async () => {
    const profile = {
      userId: 12,
      fullName: 'Private Details',
      profileVisibility: true,
      showDistanceAndArea: false,
      showGenderWiseRatings: false,
      profilePhoto: 'https://example.com/profile.jpg',
      location: 'Indiranagar',
      district: 'Bangalore',
      state: 'Karnataka',
      latitude: 12.9716,
      longitude: 77.5946,
      gender: 'Female',
      dob: new Date('1995-01-01'),
      categories: ['Travel Support'],
      hourlyRate: 100,
      categoryRates: {},
      languages: ['English'],
      vehicles: ['bike', 'scooter'],
      canRideBike: true,
      willingRequesterBike: false,
      gallery: [],
      instantAvailable: false,
      instantCategories: [],
      user: {
        isActive: true,
        tenureId: 'PRIV12',
        email: 'private@example.com',
        phone: '9999999999',
      },
    };
    (prisma.profile.findMany as any).mockResolvedValue([profile]);

    const [result] = await DiscoverService.searchMates(2, {
      latitude: 12.97,
      longitude: 77.59,
    });

    expect(result.showDistanceAndArea).toBe(false);
    expect(result.location).toBeNull();
    expect(result.district).toBe('');
    expect(result.distanceKm).toBeNull();
    expect(result.latitude).toBeNull();
    expect(result.longitude).toBeNull();
    expect(result.showGenderWiseRatings).toBe(false);
    expect(result.vehicles).toEqual(['bike', 'scooter']);
    expect(result.canRideBike).toBe(true);
    expect(result.willingRequesterBike).toBe(false);
    expect(result.ratingByGender).toEqual({
      all: null,
      male: null,
      female: null,
      other: null,
    });
  });

  it('excludes the current user and applies text search', async () => {
    const profiles = [
      {
        userId: 2,
        fullName: 'Jane Doe',
        profilePhoto: 'https://example.com/a.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        latitude: 12.9716,
        longitude: 77.5946,
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['Travel Mate'],
        hourlyRate: 80,
        languages: ['English'],
        about: 'Hello',
        aadhaarVerified: true,
        user: {
          tenureId: 'AB123',
          email: 'jane@example.com',
          phone: '9999999999',
        },
      },
      {
        userId: 1,
        fullName: 'Me',
        profilePhoto: 'https://example.com/b.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Man',
        dob: new Date('1995-01-01'),
        categories: ['Food Mate'],
        hourlyRate: 50,
        languages: ['English'],
        about: null,
        aadhaarVerified: false,
        user: {
          tenureId: 'CD456',
          email: 'me@example.com',
          phone: '8888888888',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const results = await DiscoverService.searchMates(1, {
      q: 'jane',
    });

    expect(prisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: { notIn: [1] },
        }),
      }),
    );
    expect(results).toHaveLength(1);
    expect(results[0].fullName).toBe('Jane Doe');
    expect(results[0].tenureId).toBe('AB123');
  });

  it('filters mates by category id or label', async () => {
    const profiles = [
      {
        userId: 3,
        fullName: 'Travel User',
        profilePhoto: 'https://example.com/a.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['travel'],
        hourlyRate: 80,
        languages: ['English'],
        about: 'Hello',
        aadhaarVerified: true,
        user: {
          tenureId: 'AB123',
          email: 'travel@example.com',
          phone: '9999999991',
        },
      },
      {
        userId: 4,
        fullName: 'Food User',
        profilePhoto: 'https://example.com/b.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Man',
        dob: new Date('1995-01-01'),
        categories: ['Food Mate'],
        hourlyRate: 50,
        languages: ['English'],
        about: null,
        aadhaarVerified: false,
        user: {
          tenureId: 'CD456',
          email: 'food@example.com',
          phone: '9999999992',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const byId = await DiscoverService.searchMates(1, {
      category: 'travel',
    });
    expect(byId).toHaveLength(1);
    expect(byId[0].fullName).toBe('Travel User');

    const byLabel = await DiscoverService.searchMates(1, {
      category: 'Food Mate',
    });
    expect(byLabel).toHaveLength(1);
    expect(byLabel[0].fullName).toBe('Food User');
  });

  it('filters mates who know any selected language', async () => {
    const profiles = [
      {
        userId: 3,
        fullName: 'Hindi User',
        profilePhoto: 'https://example.com/a.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 80,
        languages: ['Hindi'],
        about: 'Hello',
        aadhaarVerified: true,
        user: {
          tenureId: 'HI123',
          email: 'hindi@example.com',
          phone: '9999999991',
        },
      },
      {
        userId: 4,
        fullName: 'Kannada User',
        profilePhoto: 'https://example.com/b.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Man',
        dob: new Date('1995-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 50,
        languages: ['Kannada'],
        about: null,
        aadhaarVerified: false,
        user: {
          tenureId: 'KA123',
          email: 'kannada@example.com',
          phone: '9999999992',
        },
      },
      {
        userId: 5,
        fullName: 'Tamil User',
        profilePhoto: 'https://example.com/c.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Man',
        dob: new Date('1995-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 50,
        languages: ['Tamil'],
        about: null,
        aadhaarVerified: false,
        user: {
          tenureId: 'TA123',
          email: 'tamil@example.com',
          phone: '9999999993',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const results = await DiscoverService.searchMates(1, {
      languages: ['english', 'kannada'],
    });

    expect(results).toHaveLength(1);
    expect(results[0].fullName).toBe('Kannada User');
  });

  it('lists instant mates while Ready Now has not expired', async () => {
    const profiles = [
      {
        userId: 5,
        fullName: 'Ready User',
        profilePhoto: 'https://example.com/ready.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 120,
        categoryRates: {},
        languages: ['English'],
        about: 'Ready now',
        availableDays: [],
        availableTimeRange: null,
        bestTime: null,
        aadhaarVerified: true,
        gallery: [],
        instagram: null,
        facebook: null,
        youtube: null,
        website: null,
        instantAvailable: true,
        instantAvailableUntil: null,
        instantCategories: [],
        instantNote: null,
        user: {
          tenureId: 'IN123',
          email: 'ready@example.com',
          phone: '9999999993',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const results = await DiscoverService.getInstantMates(1, {});

    expect(prisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          instantAvailableUntil: { gt: expect.any(Date) },
        }),
      }),
    );
    expect(results).toHaveLength(1);
    expect(results[0].fullName).toBe('Ready User');
    expect(results[0].instantAvailable).toBe(true);
  });

  it('lists instant mates even when their browse profile is not fully completed', async () => {
    const profiles = [
      {
        userId: 9,
        fullName: 'User 1',
        profilePhoto: null,
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: [],
        hourlyRate: null,
        categoryRates: {},
        languages: ['English'],
        about: 'Ready now',
        availableDays: [],
        availableTimeRange: null,
        bestTime: null,
        aadhaarVerified: false,
        gallery: [],
        instagram: null,
        facebook: null,
        youtube: null,
        website: null,
        instantAvailable: true,
        instantAvailableUntil: new Date(Date.now() + 60 * 60 * 1000),
        instantCategories: [],
        instantNote: null,
        user: {
          tenureId: 'RD123',
          email: 'ready@example.com',
          phone: '9999999993',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const results = await DiscoverService.getInstantMates(2, {});

    expect(prisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({
          categories: expect.anything(),
        }),
      }),
    );
    expect(results).toHaveLength(1);
    expect(results[0].fullName).toBe('User 1');
    expect(results[0].category).toBe('Support Based on Request');
    expect(results[0].profilePhoto).toBeNull();
    expect(results[0].instantAvailable).toBe(true);
  });

  it('returns only supporters within the requested meet-location radius', async () => {
    const profiles = [
      {
        userId: 6,
        fullName: 'Near User',
        profilePhoto: 'https://example.com/near.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        latitude: 12.9716,
        longitude: 77.5946,
        gender: 'Man',
        dob: new Date('1997-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 100,
        categoryRates: {},
        languages: ['English'],
        about: null,
        availableDays: [],
        availableTimeRange: null,
        bestTime: null,
        aadhaarVerified: true,
        gallery: [],
        instagram: null,
        facebook: null,
        youtube: null,
        website: null,
        instantAvailable: false,
        instantAvailableUntil: null,
        instantCategories: [],
        instantNote: null,
        user: {
          tenureId: 'NE123',
          email: 'near@example.com',
          phone: '9999999994',
        },
      },
    ];

    profiles.push({
      ...profiles[0],
      userId: 7,
      fullName: 'Far User',
      latitude: 14.0716,
      user: {
        tenureId: 'FR123',
        email: 'far@example.com',
        phone: '9999999995',
      },
    });

    (prisma.profile.findMany as any).mockResolvedValue(profiles);

    const results = await DiscoverService.searchMates(1, {
      latitude: 12.9716,
      longitude: 77.5946,
      radiusKm: 100,
    });

    expect(results).toHaveLength(1);
    expect(results[0].distanceKm).toBe(0);
  });

  it('keeps location-off supporters visible without returning a stale distance', async () => {
    const profile = {
      userId: 8,
      fullName: 'Location Off User',
      profilePhoto: 'https://example.com/location-off.jpg',
      location: 'Bangalore',
      district: 'Bangalore',
      state: 'Karnataka',
      latitude: null,
      longitude: null,
      gender: 'Woman',
      dob: new Date('1997-01-01'),
      categories: ['Shopping support'],
      hourlyRate: 100,
      categoryRates: {},
      languages: ['English'],
      about: null,
      availableDays: [],
      availableTimeRange: null,
      bestTime: null,
      aadhaarVerified: true,
      gallery: [],
      instagram: null,
      facebook: null,
      youtube: null,
      website: null,
      instantAvailable: false,
      instantAvailableUntil: null,
      instantCategories: [],
      instantNote: null,
      user: {
        tenureId: 'OF123',
        email: 'off@example.com',
        phone: '9999999996',
      },
    };
    (prisma.profile.findMany as any).mockResolvedValue([profile]);

    const results = await DiscoverService.searchMates(1, {
      latitude: 12.9716,
      longitude: 77.5946,
      radiusKm: 100,
    });

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      locationAvailable: false,
      distanceKm: null,
      latitude: null,
      longitude: null,
    });
  });

  it('keeps live mates discoverable and marks them busy today', async () => {
    const profiles = [
      {
        userId: 7,
        fullName: 'Live User',
        profilePhoto: 'https://example.com/live.jpg',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['Shopping support'],
        hourlyRate: 120,
        categoryRates: {},
        languages: ['English'],
        about: null,
        professions: [],
        availableDays: [],
        availableTimeRange: null,
        bestTime: null,
        aadhaarVerified: true,
        gallery: [],
        instagram: null,
        facebook: null,
        youtube: null,
        website: null,
        instantAvailable: true,
        instantAvailableUntil: null,
        instantCategories: [],
        instantNote: null,
        user: {
          tenureId: 'LV123',
          email: 'live@example.com',
          phone: '9999999995',
        },
      },
    ];

    (prisma.profile.findMany as any).mockResolvedValue(profiles);
    (prisma.session.findMany as any).mockResolvedValue([
      {
        senderId: 8,
        receiverId: 7,
        status: 'RUNNING',
      },
    ]);

    const results = await DiscoverService.searchMates(1, {
      q: 'live',
    });

    expect(results).toHaveLength(1);
    expect(results[0].fullName).toBe('Live User');
    expect(results[0].busyToday).toBe(true);
    expect(results[0].activeSessionStatus).toBe('RUNNING');
  });

  it('saves by supporter identity and returns that supporter for every offered category', async () => {
    (prisma.savedMate.findMany as any).mockResolvedValue([{ mateUserId: 7 }]);
    (prisma.profile.findMany as any).mockResolvedValue([
      {
        userId: 7,
        fullName: 'Multi Support User',
        profilePhoto: 'https://example.com/multi.jpg',
        location: 'Bangalore',
        district: 'Bangalore',
        state: 'Karnataka',
        gender: 'Woman',
        dob: new Date('1998-01-01'),
        categories: ['Hospital Support', 'Shopping Support'],
        categoryRates: {
          'Hospital Support': 200,
          'Shopping Support': 150,
        },
        hourlyRate: 150,
        languages: ['English'],
        gallery: [],
        user: {
          tenureId: 'MS123',
          email: 'multi@example.com',
          phone: '9999999995',
          isActive: true,
        },
      },
    ]);

    await DiscoverService.saveMate(1, 7);
    expect(prisma.savedMate.upsert).toHaveBeenCalledWith({
      where: { userId_mateUserId: { userId: 1, mateUserId: 7 } },
      update: {},
      create: { userId: 1, mateUserId: 7 },
    });

    const hospital = await DiscoverService.listSavedMates(1, {
      category: 'Hospital Support',
    });
    const shopping = await DiscoverService.listSavedMates(1, {
      category: 'Shopping Support',
    });

    expect(hospital).toHaveLength(1);
    expect(shopping).toHaveLength(1);
    expect(hospital[0]).toMatchObject({
      userId: 7,
      saved: true,
      categories: ['Hospital Support', 'Shopping Support'],
    });
  });
});
