/** Non-component exports of `profile-photo-picker.tsx` (the fast-refresh rule keeps them apart). */

/** Longest side of the photo sent to ABDM. ABDM's own profile photos are small (a few KB). */
const MAX_SIDE = 480;

/**
 * A picked or captured image as a base64 JPEG (no data-URL prefix), scaled so its longest side is
 * at most MAX_SIDE. care_abdm_be refuses anything that is not a JPEG or PNG, or above 1 MB.
 */
export async function photoToJpegBase64(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("not an image"));
      img.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85).split(",", 2)[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}
