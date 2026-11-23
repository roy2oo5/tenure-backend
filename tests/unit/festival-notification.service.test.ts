import { prisma } from '@/config/database';
import { festivalWishesOn } from '@/data/festival-calendar';
import {
  festivalNotificationTimeForDate,
  nextFestivalNotificationCheck,
  sendDueFestivalNotifications,
} from '@/services/festival-notification.service';
import { NotificationService } from '@/services/notification.service';

vi.mock('@/config/database', () => ({
  prisma: { user: { findMany: vi.fn() } },
}));

vi.mock('@/services/notification.service', () => ({
  NotificationService: { createNotificationOnce: vi.fn() },
}));

describe('festival notification scheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (NotificationService.createNotificationOnce as any).mockResolvedValue({ id: 1 });
  });

  it('uses the festival dates and messages from the mobile calendar', () => {
    expect(festivalWishesOn(2026, 11, 24)).toEqual([
      { name: 'Guru Nanak Jayanti', message: 'Happy Guru Nanak Jayanti!' },
      { name: 'Dev Diwali', message: 'Happy Dev Diwali!' },
    ]);
    expect(festivalWishesOn(2027, 3, 10)).toEqual([
      { name: 'Eid-ul-Fitr', message: 'Eid Mubarak!' },
    ]);
    expect(festivalWishesOn(2030, 1, 26)).toEqual([
      { name: 'Republic Day', message: 'Happy Republic Day!' },
    ]);
  });

  it('maps 10:00 AM IST to 04:30 UTC', () => {
    expect(festivalNotificationTimeForDate(2026, 11, 24).toISOString()).toBe(
      '2026-11-24T04:30:00.000Z',
    );
    expect(nextFestivalNotificationCheck(new Date('2026-11-23T18:00:00.000Z')).toISOString()).toBe(
      '2026-11-24T04:30:00.000Z',
    );
  });

  it('does not send before 10:00 AM IST', async () => {
    await expect(sendDueFestivalNotifications(new Date('2026-11-24T04:29:59.000Z'))).resolves.toBe(
      0,
    );
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('sends one combined, idempotent wish to every active user', async () => {
    (prisma.user.findMany as any).mockResolvedValueOnce([{ id: 11 }, { id: 22 }]);

    await expect(sendDueFestivalNotifications(new Date('2026-11-24T04:30:00.000Z'))).resolves.toBe(
      2,
    );

    const message = 'Happy Guru Nanak Jayanti! Happy Dev Diwali!';
    expect(NotificationService.createNotificationOnce).toHaveBeenNthCalledWith(
      1,
      11,
      'festival_wish',
      message,
      'festival_wish:2026-11-24:user:11',
    );
    expect(NotificationService.createNotificationOnce).toHaveBeenNthCalledWith(
      2,
      22,
      'festival_wish',
      message,
      'festival_wish:2026-11-24:user:22',
    );
  });
});
