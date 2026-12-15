import { NextFunction, Request, Response } from 'express';
import { ProfileController } from '@/controllers/profile.controller';
import { prisma } from '@/config/database';
import AdmZip from 'adm-zip';
import { PNG } from 'pngjs';

vi.mock('@/config/database', () => ({
  prisma: {
    savedAddress: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    profile: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/services/websocket.service', () => ({
  notifyNearbySupportersChanged: vi.fn(),
  notifyProfilePrivacyChanged: vi.fn(),
}));

function response() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('ProfileController saved meet addresses', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('selects a meet address without overwriting the user live location', async () => {
    const address = {
      id: 12,
      userId: 7,
      label: 'Meeting point',
      latitude: 12.9716,
      longitude: 77.5946,
      isSelected: false,
    };
    vi.mocked(prisma.savedAddress.findFirst).mockResolvedValue(address as never);
    vi.mocked(prisma.savedAddress.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.savedAddress.update).mockResolvedValue({
      ...address,
      isSelected: true,
    } as never);
    vi.mocked(prisma.$transaction).mockResolvedValue([] as never);

    const req = {
      user: { id: 7 },
      params: { addressId: '12' },
    } as unknown as Request;
    const res = response();
    const next = vi.fn() as unknown as NextFunction;

    await ProfileController.selectSavedAddress(req, res, next);

    expect(prisma.savedAddress.updateMany).toHaveBeenCalledWith({
      where: { userId: 7, isSelected: true },
      data: { isSelected: false },
    });
    expect(prisma.savedAddress.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: { isSelected: true },
    });
    expect(prisma.profile.update).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('ProfileController official identity-document sources', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('rejects an Aadhaar ZIP uploaded from another app', async () => {
    const zip = new AdmZip();
    zip.addFile('credential.txt', Buffer.from('signed credential'));
    const req = {
      user: { id: 7 },
      body: { sourcePackage: 'com.android.documentsui' },
      files: {
        credential: [{ buffer: zip.toBuffer() }],
      },
    } as unknown as Request;
    const next = vi.fn();

    await ProfileController.verifySharedAadhaarCredential(
      req,
      response(),
      next as unknown as NextFunction,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({
      message: 'Please share ZIP files directly from the Aadhaar app.',
      statusCode: 400,
    });
  });

  it('returns verified details when an Aadhaar credential was already processed', async () => {
    const zip = new AdmZip();
    zip.addFile('credential.txt', Buffer.from('signed credential'));
    vi.mocked(prisma.profile.findUnique).mockResolvedValue({
      aadhaarVerified: true,
      aadhaarMasked: 'XXXX XXXX 1234',
      aadhaarName: 'Test User',
      aadhaarAddress: 'Test address',
      aadhaarVerificationMethod: 'madhaar',
      dob: new Date('1990-01-02T00:00:00.000Z'),
      gender: 'Female',
    } as never);
    const req = {
      user: { id: 7 },
      body: { sourcePackage: 'in.gov.uidai.pehchaan' },
      files: {
        credential: [{ buffer: zip.toBuffer() }],
      },
    } as unknown as Request;
    const res = response();
    const next = vi.fn();

    await ProfileController.verifySharedAadhaarCredential(
      req,
      res,
      next as unknown as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          alreadyVerified: true,
          profile: expect.objectContaining({
            aadhaarName: 'Test User',
            aadhaarAddress: 'Test address',
            dob: new Date('1990-01-02T00:00:00.000Z'),
            gender: 'Female',
          }),
        }),
      }),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a DigiLocker image uploaded from another app', async () => {
    const image = PNG.sync.write({
      width: 1,
      height: 1,
      data: Buffer.from([255, 255, 255, 255]),
    });
    const req = {
      user: { id: 7 },
      body: { sourcePackage: 'com.whatsapp' },
      file: { buffer: image },
    } as unknown as Request;
    const next = vi.fn();

    await ProfileController.storeAadhaarImageDetails(
      req,
      response(),
      next as unknown as NextFunction,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({
      message: 'Please share PNG or JPG files directly from the DigiLocker app.',
      statusCode: 400,
    });
    expect(prisma.profile.update).not.toHaveBeenCalled();
  });
});
