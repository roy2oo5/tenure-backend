import { UserService } from '@/services/user.service';
import { prisma } from '@/config/database';
import { Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { RequestService } from '@/services/request.service';

vi.mock('@/config/database', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    profile: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/services/request.service', () => ({
  RequestService: {
    hasActiveRequests: vi.fn(),
  },
}));

vi.mock('@/utils/tenure-id', () => ({
  generateUniqueTenureId: vi.fn().mockResolvedValue('AB123'),
}));

vi.mock('@/services/websocket.service', () => ({
  disconnectUserForNewLogin: vi.fn(),
  sendGlobalToAll: vi.fn(),
}));

vi.mock('@/services/auth-session.service', () => ({
  AuthSessionService: {
    create: vi.fn().mockResolvedValue({
      token: 'mocked-jwt-token',
      refreshToken: 'mocked-refresh-token',
    }),
  },
}));

vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn().mockResolvedValue('hashedPassword123'),
    compare: vi.fn(),
  },
}));

describe('UserService', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('register', () => {
    it('should register a user successfully and return details and token', async () => {
      const mockUserData = {
        email: 'test@example.com',
        password: 'password123',
        name: 'Test User',
      };

      const mockDbUser = {
        id: 123,
        tenureId: null,
        email: 'test@example.com',
        phone: null,
        password: 'hashedPassword123',
        name: 'Test User',
        role: Role.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock DB methods
      (prisma.user.findUnique as any).mockResolvedValue(null);
      (prisma.user.create as any).mockResolvedValue(mockDbUser);

      const result = await UserService.register(
        mockUserData,
        'device-id-123456',
        new Date('1990-01-01'),
      );

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: mockUserData.email } });
      expect(bcrypt.hash).toHaveBeenCalledWith(mockUserData.password, 12);
      expect(prisma.user.create).toHaveBeenCalled();
      expect(result.token).toBe('mocked-jwt-token');
      expect(result.user.email).toBe(mockUserData.email);
      expect(result.user).not.toHaveProperty('password');
    });

    it('should throw an error if the email is already registered', async () => {
      const mockUserData = {
        email: 'test@example.com',
        password: 'password123',
      };

      const existingUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'test@example.com',
      };

      (prisma.user.findUnique as any).mockResolvedValue(existingUser);

      await expect(
        UserService.register(mockUserData, 'device-id-123456', new Date('1990-01-01')),
      ).rejects.toThrow('Email address is already registered');
    });

    it('should reject registration for a user under 18', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-31T12:00:00.000Z'));

      await expect(
        UserService.register(
          { email: 'young@example.com', password: 'password123' },
          'device-id-123456',
          new Date('2008-11-01T00:00:00.000Z'),
        ),
      ).rejects.toThrow('You must be at least 18 years old to use this app.');
      expect(prisma.user.create).not.toHaveBeenCalled();

      vi.useRealTimers();
    });
  });

  describe('authenticateByPhone', () => {
    it('should return token for an existing user matched by phone', async () => {
      const existingUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'phone_9876543210@tenure.app',
        phone: '9876543210',
        password: 'hashedPassword123',
        name: 'User 9876543210',
        role: Role.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (prisma.user.findUnique as any).mockResolvedValue(existingUser);
      (prisma.user.update as any).mockResolvedValue({
        ...existingUser,
        isActive: true,
        authVersion: 1,
        lastLoginAt: new Date(),
      });

      const result = await UserService.authenticateByPhone('9876543210', 'device-id-123456');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { phone: '9876543210' } });
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(result.token).toBe('mocked-jwt-token');
      expect(result.user.phone).toBe('9876543210');
    });

    it('should block login when the existing user is under 18', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-31T12:00:00.000Z'));

      const existingUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'phone_9876543210@tenure.app',
        phone: '9876543210',
        password: 'hashedPassword123',
        name: 'Young User',
        role: Role.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(existingUser as never);
      vi.mocked(prisma.profile.findUnique).mockResolvedValueOnce({
        dob: new Date('2008-11-01T00:00:00.000Z'),
      } as never);

      await expect(
        UserService.authenticateByPhone('9876543210', 'device-id-123456'),
      ).rejects.toThrow('You must be at least 18 years old to use this app.');
      expect(prisma.user.update).not.toHaveBeenCalled();

      vi.useRealTimers();
    });

    it('should create a new user when phone is not registered', async () => {
      const newUser = {
        id: 456,
        tenureId: null,
        email: 'phone_9876543210@tenure.app',
        phone: '9876543210',
        password: 'hashedPassword123',
        name: 'User 9876543210',
        role: Role.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (prisma.user.findUnique as any).mockResolvedValue(null);
      (prisma.user.create as any).mockResolvedValue(newUser);

      const result = await UserService.authenticateByPhone('9876543210', 'device-id-123456');

      expect(prisma.user.create).toHaveBeenCalled();
      expect(result.user.phone).toBe('9876543210');
      expect(result.token).toBe('mocked-jwt-token');
    });

    it('should reactivate a deactivated user account by setting isActive to true', async () => {
      const deactivatedUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'phone_9876543210@tenure.app',
        phone: '9876543210',
        password: 'hashedPassword123',
        name: 'User 9876543210',
        role: Role.USER,
        isActive: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (prisma.user.findUnique as any).mockResolvedValue(deactivatedUser);
      (prisma.user.update as any).mockResolvedValue({
        ...deactivatedUser,
        isActive: true,
        authVersion: 1,
        lastLoginAt: new Date(),
      });

      const result = await UserService.authenticateByPhone('9876543210', 'device-id-123456');

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: deactivatedUser.id },
        data: {
          isActive: true,
          authVersion: { increment: 1 },
          lastLoginAt: expect.any(Date),
          activeDeviceId: 'device-id-123456',
        },
      });
      expect(result.user.isActive).toBe(true);
    });
  });

  describe('phoneLoginStatus', () => {
    it('does not report another-device login for the same device', async () => {
      (prisma.user.findUnique as any).mockResolvedValue({
        lastLoginAt: new Date(),
        activeDeviceId: 'same-device-id',
      });

      await expect(
        UserService.phoneLoginStatus('9876543210', 'same-device-id'),
      ).resolves.toEqual({ loggedInElsewhere: false });
    });

    it('reports another-device login for a different device', async () => {
      (prisma.user.findUnique as any).mockResolvedValue({
        lastLoginAt: new Date(),
        activeDeviceId: 'first-device-id',
      });

      await expect(
        UserService.phoneLoginStatus('9876543210', 'second-device-id'),
      ).resolves.toEqual({ loggedInElsewhere: true });
    });
  });

  describe('login', () => {
    it('should login an active user successfully', async () => {
      const activeUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'test@example.com',
        password: 'hashedPassword123',
        role: Role.USER,
        isActive: true,
      };

      (prisma.user.findUnique as any).mockResolvedValue(activeUser);
      (bcrypt.compare as any).mockResolvedValue(true);

      const result = await UserService.login({ email: 'test@example.com', password: 'password123' }, 'device-id-123456');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: 'test@example.com' } });
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(result.token).toBe('mocked-jwt-token');
      expect(result.user.isActive).toBe(true);
    });

    it('should reactivate a deactivated user on login', async () => {
      const deactivatedUser = {
        id: 123,
        tenureId: 'AB123',
        email: 'test@example.com',
        password: 'hashedPassword123',
        role: Role.USER,
        isActive: false,
      };

      (prisma.user.findUnique as any).mockResolvedValue(deactivatedUser);
      (bcrypt.compare as any).mockResolvedValue(true);
      (prisma.user.update as any).mockResolvedValue({
        ...deactivatedUser,
        isActive: true,
      });

      const result = await UserService.login({ email: 'test@example.com', password: 'password123' }, 'device-id-123456');

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: deactivatedUser.id },
        data: { isActive: true },
      });
      expect(result.user.isActive).toBe(true);
    });
  });

  describe('deleteUser', () => {
    it('should permanently delete user account', async () => {
      (prisma.user.delete as any).mockResolvedValue({});

      await UserService.deleteUser(123);

      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 123 },
      });
    });
  });

  describe('deleteOwnAccount', () => {
    const transactionClient = {
      $queryRaw: vi.fn(),
      user: { delete: vi.fn() },
    };

    beforeEach(() => {
      transactionClient.$queryRaw.mockResolvedValue([{ id: 123 }]);
      transactionClient.user.delete.mockResolvedValue({});
      (prisma.$transaction as any).mockImplementation((callback: any) =>
        callback(transactionClient),
      );
    });

    it('locks the account and blocks deletion when an active request exists', async () => {
      vi.mocked(RequestService.hasActiveRequests).mockResolvedValue(true);

      await expect(UserService.deleteOwnAccount(123)).rejects.toMatchObject({ statusCode: 409 });

      const query = transactionClient.$queryRaw.mock.calls[0][0] as { strings: string[] };
      expect(query.strings.join('?')).toContain('FOR UPDATE');
      expect(RequestService.hasActiveRequests).toHaveBeenCalledWith(123, transactionClient);
      expect(transactionClient.user.delete).not.toHaveBeenCalled();
    });

    it('deletes inside the locked transaction when no active request exists', async () => {
      vi.mocked(RequestService.hasActiveRequests).mockResolvedValue(false);

      await UserService.deleteOwnAccount(123);

      expect(transactionClient.user.delete).toHaveBeenCalledWith({ where: { id: 123 } });
    });
  });

  describe('logout', () => {
    it('turns off Ready Now before clearing the login session', async () => {
      (prisma.profile.updateMany as any).mockResolvedValue({ count: 1 });
      (prisma.user.update as any).mockResolvedValue({});

      await UserService.logout(123);

      expect(prisma.profile.updateMany).toHaveBeenCalledWith({
        where: { userId: 123, instantAvailable: true },
        data: {
          instantAvailable: false,
          readyNowEnabled: false,
          instantAvailableUntil: null,
          instantCategories: [],
          instantNote: null,
        },
      });
    });
  });
});
