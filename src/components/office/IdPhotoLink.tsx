/* The office opens a photo of an ID card here. The server checks the account and records each opening. */
import type { IdPhotoRef } from "../../data/booking";

export function IdPhotoLink({ photos, who }: { photos: IdPhotoRef[]; who: string }) {
  const photo = photos.find((p) => p.who === who);
  if (!photo) return <span className="text-mauve">No photo</span>;
  return (
    <a href={`/api/id-photo/${photo.id}`} target="_blank" rel="noreferrer" className="font-semibold text-plum underline">
      Open the ID card photo
    </a>
  );
}
