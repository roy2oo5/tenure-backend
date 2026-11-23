import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import AdmZip from 'adm-zip';
import { AppError } from './app-error';

export const DIGILOCKER_ANDROID_PACKAGE = 'com.digilocker.android';
export const AADHAAR_ANDROID_PACKAGE = 'in.gov.uidai.pehchaan';

export const DIGILOCKER_SOURCE_ERROR =
  'Please share PNG or JPG files directly from the DigiLocker app.';
export const AADHAAR_SOURCE_ERROR = 'Please share ZIP files directly from the Aadhaar app.';
export const UNSUPPORTED_IDENTITY_DOCUMENT_ERROR =
  'Only PNG/JPG files from DigiLocker and ZIP files from the Aadhaar app are accepted.';

export type IdentityImageType = 'jpg' | 'png';

export function validateDigiLockerImage(buffer: Buffer, sourcePackage: unknown): IdentityImageType {
  const type = decodedImageType(buffer);
  if (!type) throw new AppError(UNSUPPORTED_IDENTITY_DOCUMENT_ERROR, 400);
  if (sourcePackage !== DIGILOCKER_ANDROID_PACKAGE) {
    throw new AppError(DIGILOCKER_SOURCE_ERROR, 400);
  }
  return type;
}

export function validateAadhaarZip(buffer: Buffer, sourcePackage: unknown): void {
  if (!isCompleteZip(buffer)) throw new AppError(UNSUPPORTED_IDENTITY_DOCUMENT_ERROR, 400);
  if (sourcePackage !== AADHAAR_ANDROID_PACKAGE) {
    throw new AppError(AADHAAR_SOURCE_ERROR, 400);
  }
}

function decodedImageType(buffer: Buffer): IdentityImageType | undefined {
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    try {
      const image = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: false });
      if (image.width > 0 && image.height > 0) return 'jpg';
    } catch {
      return undefined;
    }
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    try {
      const image = PNG.sync.read(buffer);
      if (image.width > 0 && image.height > 0) return 'png';
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function isCompleteZip(buffer: Buffer): boolean {
  if (
    buffer.length < 22 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    !(
      (buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08)
    )
  ) {
    return false;
  }
  try {
    // Parsing the central directory prevents a renamed file with only a ZIP
    // magic prefix from being accepted.
    new AdmZip(buffer).getEntries();
    return true;
  } catch {
    return false;
  }
}
