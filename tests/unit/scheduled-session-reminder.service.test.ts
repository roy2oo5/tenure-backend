import { RequestStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { NotificationService } from '@/services/notification.service';
import { sendDueScheduledSessionReminders } from '@/services/scheduled-session-reminder.service';

vi.mock('@/config/database', () => ({
  prisma: {
    request: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock('@/services/notification.service', () => ({
  NotificationService: {
    createNotification: vi.fn(),
  },
}));

describe('scheduled session reminders', () => {
  afterEach(() => vi.clearAllMocks());

  it('notifies the requester and supporter one hour before with the other participant name', async () => {
    const now = new Date('2027-01-10T09:00:00.000Z');
    const meetingTime = new Date('2027-01-10T10:00:00.000Z');
    (prisma.request.findMany as any).mockResolvedValue([
      {
        id: 41,
        senderId: 7,
        receiverId: 9,
        fromDateTime: meetingTime,
        sender: { name: 'Requester account', profile: { fullName: 'Asha Rao' } },
        receiver: { name: 'Supporter account', profile: { fullName: 'Rohan Shah' } },
      },
    ]);
    (prisma.request.updateMany as any).mockResolvedValue({ count: 1 });
    (NotificationService.createNotification as any).mockResolvedValue({});

    await expect(sendDueScheduledSessionReminders(now)).resolves.toBe(1);

    expect(prisma.request.findMany).toHaveBeenCalledWith({
      where: {
        status: RequestStatus.CONFIRMED,
        instantBooking: false,
        session: null,
        scheduledReminderSentAt: null,
        fromDateTime: { gte: now, lte: meetingTime },
      },
      select: expect.objectContaining({
        sender: expect.any(Object),
        receiver: expect.any(Object),
      }),
    });
    expect(NotificationService.createNotification).toHaveBeenCalledTimes(2);
    expect(NotificationService.createNotification).toHaveBeenCalledWith(
      7,
      'session_scheduled_reminder',
      'You have support today with Rohan Shah.',
    );
    expect(NotificationService.createNotification).toHaveBeenCalledWith(
      9,
      'session_scheduled_reminder',
      'You have support today with Asha Rao.',
    );
  });

  it('does not send again when another scheduler has already claimed the request', async () => {
    (prisma.request.findMany as any).mockResolvedValue([
      {
        id: 41,
        senderId: 7,
        receiverId: 9,
        fromDateTime: new Date('2027-01-10T10:00:00.000Z'),
        sender: { name: 'Asha', profile: null },
        receiver: { name: 'Rohan', profile: null },
      },
    ]);
    (prisma.request.updateMany as any).mockResolvedValue({ count: 0 });

    await expect(
      sendDueScheduledSessionReminders(new Date('2027-01-10T09:00:00.000Z')),
    ).resolves.toBe(0);
    expect(NotificationService.createNotification).not.toHaveBeenCalled();
  });
});
