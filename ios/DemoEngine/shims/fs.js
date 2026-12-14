import legacyPhotos from '../../../server/legacy-photos.json';
import photos from '../../../server/photos.json';
export const mkdirSync = () => {};
export const readdirSync = () => [];
export const rmSync = () => {};
export function readFileSync(path) {
  if (String(path.href || path).endsWith('legacy-photos.json')) return JSON.stringify(legacyPhotos);
  if (String(path.href || path).endsWith('photos.json')) return JSON.stringify(photos);
  throw new Error('No such file');
}
