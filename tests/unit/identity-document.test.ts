import { describe, expect, it } from 'vitest';
import AdmZip from 'adm-zip';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import {
  AADHAAR_ANDROID_PACKAGE,
  AADHAAR_SOURCE_ERROR,
  DIGILOCKER_ANDROID_PACKAGE,
  DIGILOCKER_SOURCE_ERROR,
  UNSUPPORTED_IDENTITY_DOCUMENT_ERROR,
  validateAadhaarZip,
  validateDigiLockerImage,
} from '../../src/utils/identity-document';

const jpegBuffer = jpeg.encode(
  { width: 1, height: 1, data: Buffer.from([255, 255, 255, 255]) },
  90,
).data;
const pngBuffer = PNG.sync.write({
  width: 1,
  height: 1,
  data: Buffer.from([255, 255, 255, 255]),
});
const zip = new AdmZip();
zip.addFile('credential.txt', Buffer.from('signed credential'));
const zipBuffer = zip.toBuffer();

describe('official identity-document upload validation', () => {
  it('accepts decoded JPEG and PNG files only from DigiLocker', () => {
    expect(validateDigiLockerImage(jpegBuffer, DIGILOCKER_ANDROID_PACKAGE)).toBe('jpg');
    expect(validateDigiLockerImage(pngBuffer, DIGILOCKER_ANDROID_PACKAGE)).toBe('png');
    expect(() => validateDigiLockerImage(jpegBuffer, 'com.whatsapp')).toThrow(
      DIGILOCKER_SOURCE_ERROR,
    );
    expect(() => validateDigiLockerImage(jpegBuffer, undefined)).toThrow(DIGILOCKER_SOURCE_ERROR);
  });

  it('accepts a parseable ZIP only from the Aadhaar app', () => {
    expect(() => validateAadhaarZip(zipBuffer, AADHAAR_ANDROID_PACKAGE)).not.toThrow();
    expect(() => validateAadhaarZip(zipBuffer, 'com.android.documentsui')).toThrow(
      AADHAAR_SOURCE_ERROR,
    );
  });

  it('rejects renamed and signature-only files', () => {
    expect(() =>
      validateDigiLockerImage(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), DIGILOCKER_ANDROID_PACKAGE),
    ).toThrow(UNSUPPORTED_IDENTITY_DOCUMENT_ERROR);
    expect(() =>
      validateAadhaarZip(Buffer.from([0x50, 0x4b, 0x03, 0x04]), AADHAAR_ANDROID_PACKAGE),
    ).toThrow(UNSUPPORTED_IDENTITY_DOCUMENT_ERROR);
  });
});
