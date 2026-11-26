import { NextFunction, Request, Response } from 'express';
import { PaymentQrService } from '../services/payment-qr.service';
import { UploadService } from '../services/upload.service';
import { AppError } from '../utils/app-error';

async function sendImage(imageUrl: string, res: Response): Promise<void> {
  const file = await UploadService.getPrivateFile(PaymentQrService.mediaKey(imageUrl));
  res.setHeader('Content-Type', file.contentType);
  // A replacement keeps the same logical endpoint, so clients must not show
  // the previous user's QR from their HTTP image cache.
  res.setHeader('Cache-Control', 'private, no-store');
  file.stream.pipe(res);
}

export class PaymentQrController {
  public static async upload(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(new AppError('You are not authenticated.', 401));
      if (!req.file?.buffer) return next(new AppError('A payment QR image is required.', 400));
      const qr = await PaymentQrService.save(
        req.user.id,
        req.file,
        req.body.sourcePackage,
        req.body.decodedPayload,
      );
      res.status(201).json({ status: 'success', data: { qr } });
    } catch (error) {
      next(error);
    }
  }

  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(new AppError('You are not authenticated.', 401));
      const qrs = await PaymentQrService.list(req.user.id);
      res.status(200).json({ status: 'success', data: { qrs } });
    } catch (error) {
      next(error);
    }
  }

  public static async ownImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(new AppError('You are not authenticated.', 401));
      const qrId = Number.parseInt(req.params.qrId, 10);
      if (!Number.isSafeInteger(qrId)) throw new AppError('Invalid payment QR ID.', 400);
      await sendImage((await PaymentQrService.owned(req.user.id, qrId)).imageUrl, res);
    } catch (error) {
      next(error);
    }
  }

  public static async requestImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user) return next(new AppError('You are not authenticated.', 401));
      const requestId = Number.parseInt(req.params.id, 10);
      if (!Number.isSafeInteger(requestId)) throw new AppError('Invalid request ID.', 400);
      await sendImage(
        (await PaymentQrService.forEndedRequest(req.user.id, requestId)).imageUrl,
        res,
      );
    } catch (error) {
      next(error);
    }
  }
}
