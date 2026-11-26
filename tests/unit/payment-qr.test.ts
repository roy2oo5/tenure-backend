import { BarcodeFormat, QRCodeWriter } from '@zxing/library';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  GOOGLE_PAY_PACKAGE,
  PHONEPE_PACKAGE,
  validatePaymentQrImage,
} from '../../src/utils/payment-qr';

function paymentQr(
  payload = 'upi://pay?pa=supporter%40upi&pn=Tenure%20Supporter',
  transparentWhite = false,
): Buffer {
  const size = 320;
  const matrix = new QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, size, size, new Map());
  const image = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      const value = matrix.get(x, y) ? 0 : 255;
      image.data[offset] = transparentWhite && value === 255 ? 0 : value;
      image.data[offset + 1] = transparentWhite && value === 255 ? 0 : value;
      image.data[offset + 2] = transparentWhite && value === 255 ? 0 : value;
      image.data[offset + 3] = transparentWhite && value === 255 ? 0 : 255;
    }
  }
  return PNG.sync.write(image);
}

describe('payment QR validation', () => {
  it('accepts a scannable UPI QR shared from PhonePe', () => {
    const result = validatePaymentQrImage(paymentQr(), PHONEPE_PACKAGE);

    expect(result.sourceApp).toBe('phonepe');
    expect(result.extension).toBe('png');
    expect(result.payload).toContain('upi://pay?');
  });

  it('accepts a PhonePe PNG whose white background is transparent', () => {
    expect(validatePaymentQrImage(paymentQr(undefined, true), PHONEPE_PACKAGE).sourceApp).toBe(
      'phonepe',
    );
  });

  it('accepts a scannable UPI QR shared from Google Pay', () => {
    expect(validatePaymentQrImage(paymentQr(), GOOGLE_PAY_PACKAGE).sourceApp).toBe('google_pay');
  });

  it('accepts a valid UPI payload detected on-device from a branded poster', () => {
    const posterWithoutServerDecodableQr = new PNG({ width: 40, height: 40 });
    posterWithoutServerDecodableQr.data.fill(255);

    const result = validatePaymentQrImage(
      PNG.sync.write(posterWithoutServerDecodableQr),
      PHONEPE_PACKAGE,
      'upi://pay?pa=vikas%40upi&pn=Vikas',
    );

    expect(result.payload).toBe('upi://pay?pa=vikas%40upi&pn=Vikas');
  });

  it('rejects a non-UPI payload reported by the on-device detector', () => {
    const imageWithoutQr = new PNG({ width: 40, height: 40 });
    imageWithoutQr.data.fill(255);

    expect(() =>
      validatePaymentQrImage(
        PNG.sync.write(imageWithoutQr),
        PHONEPE_PACKAGE,
        'https://example.com',
      ),
    ).toThrow('The image does not contain a valid, scannable UPI payment QR code.');
  });

  it('rejects other source apps before accepting the image', () => {
    expect(() => validatePaymentQrImage(paymentQr(), 'com.whatsapp')).toThrow(
      'Please share the payment QR directly from PhonePe or Google Pay.',
    );
  });

  it('rejects QR codes that are not UPI payment requests', () => {
    expect(() => validatePaymentQrImage(paymentQr('https://example.com'), PHONEPE_PACKAGE)).toThrow(
      'The image does not contain a valid, scannable UPI payment QR code.',
    );
  });
});
