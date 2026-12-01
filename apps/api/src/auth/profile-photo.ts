import { BadRequestException } from '@nestjs/common';

export const MAX_PROFILE_PHOTO_LENGTH = 65_536;
const prefix = 'data:image/jpeg;base64,';

export function validateProfilePhoto(photo: string | null) {
  if (photo === null) return null;
  if (typeof photo !== 'string' || photo.length > MAX_PROFILE_PHOTO_LENGTH ||
      !photo.startsWith(prefix) || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.slice(prefix.length))) {
    throw new BadRequestException('Choose a valid profile picture.');
  }
  const image = Buffer.from(photo.slice(prefix.length), 'base64');
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff ||
      image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9) {
    throw new BadRequestException('Choose a valid profile picture.');
  }
  return photo;
}
