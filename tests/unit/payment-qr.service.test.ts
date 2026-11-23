import { SessionStatus } from '@prisma/client';
import { prisma } from '@/config/database';
import { PaymentQrService } from '@/services/payment-qr.service';

vi.mock('@/config/database', () => ({
  prisma: {
    request: { findUnique: vi.fn() },
    paymentQr: { findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock('@/utils/payment-qr', () => ({
  validatePaymentQrImage: vi.fn(() => ({
    extension: 'png',
    payload: 'upi://pay?pa=user@upi',
    sourceApp: 'phonepe',
  })),
}));

vi.mock('@/services/upload.service', () => ({
  UploadService: {
    uploadPrivateFile: vi.fn(async () => 'users/2/payment-qrs/new.png'),
  },
}));

describe('PaymentQrService chat access', () => {
  afterEach(() => vi.clearAllMocks());

  it('does not expose a QR to users outside the support request', async () => {
    (prisma.request.findUnique as any).mockResolvedValue({
      senderId: 1,
      receiverId: 2,
      session: { status: SessionStatus.ENDED },
    });

    await expect(PaymentQrService.forEndedRequest(99, 10)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prisma.paymentQr.findFirst).not.toHaveBeenCalled();
  });

  it('does not expose a QR until the support session has ended', async () => {
    (prisma.request.findUnique as any).mockResolvedValue({
      senderId: 1,
      receiverId: 2,
      session: { status: SessionStatus.RUNNING },
    });

    await expect(PaymentQrService.forEndedRequest(1, 10)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(prisma.paymentQr.findFirst).not.toHaveBeenCalled();
  });

  it('returns only the supporter latest QR to a request participant', async () => {
    const qr = { id: 7, ownerId: 2, imageUrl: 'users/2/payment-qrs/qr.png' };
    (prisma.request.findUnique as any).mockResolvedValue({
      senderId: 1,
      receiverId: 2,
      session: { status: SessionStatus.ENDED },
    });
    (prisma.paymentQr.findFirst as any).mockResolvedValue(qr);

    await expect(PaymentQrService.forEndedRequest(1, 10)).resolves.toBe(qr);
    expect(prisma.paymentQr.findFirst).toHaveBeenCalledWith({
      where: { ownerId: 2 },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('upserts one active QR per user instead of creating another row', async () => {
    const saved = { id: 7, sourceApp: 'phonepe', createdAt: new Date() };
    (prisma.paymentQr.upsert as any).mockResolvedValue(saved);

    await expect(
      PaymentQrService.save(2, { buffer: Buffer.from('image') } as Express.Multer.File, 'source'),
    ).resolves.toBe(saved);

    expect(prisma.paymentQr.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerId: 2 },
        create: expect.objectContaining({ ownerId: 2 }),
        update: expect.objectContaining({
          imageUrl: 'users/2/payment-qrs/new.png',
          sourceApp: 'phonepe',
        }),
      }),
    );
  });
});
