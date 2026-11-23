import { prisma } from '../config/database';
import { festivalWishesOn } from '../data/festival-calendar';
import { logger } from '../utils/logger';
import { NotificationService } from './notification.service';

const IST_OFFSET_MINUTES = 5 * 60 + 30;
const SEND_HOUR = 10;
const RETRY_DELAY_MS = 60_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
const USER_BATCH_SIZE = 500;

let festivalTimer: NodeJS.Timeout | null = null;

type IstDateParts = { year: number; month: number; day: number; hour: number };

function istDateParts(value: Date): IstDateParts {
  const shifted = new Date(value.getTime() + IST_OFFSET_MINUTES * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
  };
}

export function festivalNotificationTimeForDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, SEND_HOUR) - IST_OFFSET_MINUTES * 60_000);
}

export function nextFestivalNotificationCheck(now = new Date()): Date {
  const local = istDateParts(now);
  const todayAtTen = festivalNotificationTimeForDate(local.year, local.month, local.day);
  if (now < todayAtTen) return todayAtTen;

  const nextLocalDay = new Date(Date.UTC(local.year, local.month - 1, local.day + 1));
  return festivalNotificationTimeForDate(
    nextLocalDay.getUTCFullYear(),
    nextLocalDay.getUTCMonth() + 1,
    nextLocalDay.getUTCDate(),
  );
}

export async function sendDueFestivalNotifications(now = new Date()): Promise<number> {
  const local = istDateParts(now);
  if (local.hour < SEND_HOUR) return 0;

  const wishes = festivalWishesOn(local.year, local.month, local.day);
  if (wishes.length === 0) return 0;

  const dateKey = [
    local.year,
    local.month.toString().padStart(2, '0'),
    local.day.toString().padStart(2, '0'),
  ].join('-');
  const message = wishes.map((wish) => wish.message).join(' ');
  let cursor: number | undefined;
  let sentCount = 0;
  let hadFailures = false;

  do {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      orderBy: { id: 'asc' },
      take: USER_BATCH_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true },
    });
    if (users.length === 0) break;

    const results = await Promise.allSettled(
      users.map((user) =>
        NotificationService.createNotificationOnce(
          user.id,
          'festival_wish',
          message,
          `festival_wish:${dateKey}:user:${user.id}`,
        ),
      ),
    );
    sentCount += results.filter(
      (result) => result.status === 'fulfilled' && result.value !== null,
    ).length;
    for (const result of results) {
      if (result.status === 'rejected') {
        hadFailures = true;
        logger.error(`Festival notification delivery failed: ${result.reason}`);
      }
    }
    cursor = users.at(-1)?.id;
    if (users.length < USER_BATCH_SIZE) break;
  } while (cursor !== undefined);

  if (hadFailures) {
    throw new Error('One or more festival notifications could not be delivered.');
  }
  return sentCount;
}

function armFestivalScheduler(wakeAt: Date): void {
  if (festivalTimer) clearTimeout(festivalTimer);
  festivalTimer = setTimeout(
    () => {
      festivalTimer = null;
      void runFestivalNotificationsAndScheduleNext();
    },
    Math.min(MAX_TIMER_DELAY_MS, Math.max(0, wakeAt.getTime() - Date.now())),
  );
  festivalTimer.unref();
}

async function runFestivalNotificationsAndScheduleNext(): Promise<void> {
  try {
    const sent = await sendDueFestivalNotifications();
    if (sent > 0) logger.info(`Sent ${sent} festival notification(s)`);
    armFestivalScheduler(nextFestivalNotificationCheck());
  } catch (error) {
    logger.error(`Festival notification scheduler failed: ${error}`);
    armFestivalScheduler(new Date(Date.now() + RETRY_DELAY_MS));
  }
}

export function startFestivalNotificationScheduler(): void {
  void runFestivalNotificationsAndScheduleNext();
}
