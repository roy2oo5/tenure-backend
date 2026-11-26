import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { AppError } from './app-error';

export const PHONEPE_PACKAGE = 'com.phonepe.app';
export const GOOGLE_PAY_PACKAGE = 'com.google.android.apps.nbu.paisa.user';

export function validatePaymentQrImage(
  buffer: Buffer,
  sourcePackage: unknown,
  clientDetectedPayload?: unknown,
): {
  sourceApp: 'phonepe' | 'google_pay';
  payload: string;
  extension: 'jpg' | 'png';
} {
  const sourceApp =
    sourcePackage === PHONEPE_PACKAGE
      ? 'phonepe'
      : sourcePackage === GOOGLE_PAY_PACKAGE
        ? 'google_pay'
        : null;
  if (!sourceApp) {
    throw new AppError('Please share the payment QR directly from PhonePe or Google Pay.', 400);
  }

  let width: number;
  let height: number;
  let rgba: Uint8Array | Buffer;
  let extension: 'jpg' | 'png';
  try {
    if (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      const image = PNG.sync.read(buffer);
      ({ width, height } = image);
      rgba = image.data;
      extension = 'png';
    } else if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      const image = jpeg.decode(buffer, { useTArray: true });
      ({ width, height } = image);
      rgba = image.data;
      extension = 'jpg';
    } else {
      throw new Error('Unsupported image');
    }
  } catch {
    throw new AppError('Only clear PNG or JPG payment QR images are accepted.', 400);
  }

  try {
    const luminance = new Uint8ClampedArray(width * height);
    for (let index = 0; index < luminance.length; index++) {
      const offset = index * 4;
      // PhonePe can share a transparent PNG. Composite transparent pixels on
      // white before decoding; otherwise their zero RGB values become a solid
      // black background and hide the QR modules from ZXing.
      const alpha = rgba[offset + 3] / 255;
      const red = rgba[offset] * alpha + 255 * (1 - alpha);
      const green = rgba[offset + 1] * alpha + 255 * (1 - alpha);
      const blue = rgba[offset + 2] * alpha + 255 * (1 - alpha);
      luminance[index] = Math.round((red * 299 + green * 587 + blue * 114) / 1000);
    }
    const bitmap = new BinaryBitmap(
      new HybridBinarizer(new RGBLuminanceSource(luminance, width, height)),
    );
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new MultiFormatReader();
    reader.setHints(hints);
    const payload = validateUpiPaymentPayload(reader.decode(bitmap).getText());
    return { sourceApp, payload, extension };
  } catch {
    // Branded payment posters can contain a small, logo-covered QR that ZXing
    // cannot locate in the full image. The app scans it with ML Kit and sends
    // the decoded value; validate that value again before saving anything.
    try {
      const payload = validateUpiPaymentPayload(clientDetectedPayload);
      return { sourceApp, payload, extension };
    } catch {
      throw new AppError('The image does not contain a valid, scannable UPI payment QR code.', 400);
    }
  }
}

function validateUpiPaymentPayload(value: unknown): string {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid QR payload');
  const payload = value.trim();
  const uri = new URL(payload);
  if (uri.protocol !== 'upi:' || uri.hostname !== 'pay' || !uri.searchParams.get('pa')?.trim()) {
    throw new Error('Not a UPI payment QR');
  }
  return payload;
}
