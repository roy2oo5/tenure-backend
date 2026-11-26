import { SessionStatus } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../utils/app-error';
import { validatePaymentQrImage } from '../utils/payment-qr';
import { UploadService } from './upload.service';

export class PaymentQrService {
  public static async save(
    userId: number,
    file: Express.Multer.File,
    sourcePackage: unknown,
    clientDetectedPayload?: unknown,
  ) {
    const validated = validatePaymentQrImage(file.buffer, sourcePackage, clientDetectedPayload);
    const normalizedFile: Express.Multer.File = {
      ...file,
      originalname: `payment-qr.${validated.extension}`,
      mimetype: validated.extension === 'png' ? 'image/png' : 'image/jpeg',
    };
    const imageUrl = await UploadService.uploadPrivateFile(
      normalizedFile,
      `users/${userId}/payment-qrs`,
    );
    return prisma.paymentQr.upsert({
      where: { ownerId: userId },
      create: {
        ownerId: userId,
        imageUrl,
        qrPayload: validated.payload,
        sourceApp: validated.sourceApp,
      },
      update: {
        imageUrl,
        qrPayload: validated.payload,
        sourceApp: validated.sourceApp,
        createdAt: new Date(),
      },
      select: { id: true, sourceApp: true, createdAt: true },
    });
  }

  public static list(userId: number) {
    return prisma.paymentQr.findMany({
      where: { ownerId: userId },
      take: 1,
      select: { id: true, sourceApp: true, createdAt: true },
    });
  }

  public static async owned(userId: number, qrId: number) {
    const qr = await prisma.paymentQr.findFirst({ where: { id: qrId, ownerId: userId } });
    if (!qr) throw new AppError('Payment QR not found.', 404);
    return qr;
  }

  public static async forEndedRequest(userId: number, requestId: number) {
    const request = await prisma.request.findUnique({
      where: { id: requestId },
      select: {
        senderId: true,
        receiverId: true,
        session: { select: { status: true } },
      },
    });
    if (!request || (request.senderId !== userId && request.receiverId !== userId)) {
      throw new AppError('Payment QR not found.', 404);
    }
    if (request.session?.status !== SessionStatus.ENDED) {
      throw new AppError('The support session must end before viewing the payment QR.', 403);
    }
    const qr = await prisma.paymentQr.findFirst({
      where: { ownerId: request.receiverId },
      orderBy: { createdAt: 'desc' },
    });
    if (!qr) throw new AppError('Payment QR not found.', 404);
    return qr;
  }

  public static mediaKey(imageUrl: string): string {
    if (imageUrl.startsWith('users/')) return imageUrl;
    const pathname = new URL(imageUrl, 'http://localhost').pathname;
    const prefix = '/api/upload/media/';
    if (pathname.startsWith(prefix)) return pathname.slice(prefix.length);
    throw new AppError('Payment QR image is unavailable.', 404);
  }
}
