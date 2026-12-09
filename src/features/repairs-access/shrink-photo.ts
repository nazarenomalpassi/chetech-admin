import { MAX_REPAIR_IMAGE_BYTES } from "./attachments";

// Fotos de las órdenes: el navegador las achica antes de subirlas, así cada
// una pesa unos cientos de KB en vez de los 3 a 6 MB que saca un celular.
// Si algo falla o el resultado no es más liviano, se sube la original.

export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.82;
const SHRINKABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
// Más grande que esto no se intenta decodificar: puede agotar la memoria del celular.
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;

export type PhotoSize = { width: number; height: number };

export function fitWithin(
  width: number,
  height: number,
  maxSide = PHOTO_MAX_SIDE
): PhotoSize | null {
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

export function photoFileName(original: string, mime: string) {
  const extension = mime === "image/webp" ? "webp" : "jpg";
  const base = original.replace(/\.[^./\\]*$/, "").trim() || "foto";
  return `${base}.${extension}`;
}

export function pickLighterPhoto(original: File, candidate: File | null) {
  if (!candidate || candidate.size === 0) return original;
  return candidate.size < original.size ? candidate : original;
}

export type DecodedPhoto = PhotoSize & { source: unknown; close?: () => void };
export type PhotoTools = {
  decode(file: File): Promise<DecodedPhoto>;
  encode(photo: DecodedPhoto, size: PhotoSize, type: string, quality: number): Promise<Blob | null>;
};

export async function shrinkRepairPhoto(file: File, tools: PhotoTools = browserPhotoTools) {
  if (!SHRINKABLE_TYPES.has(file.type) || file.size > MAX_SOURCE_BYTES) return file;
  let photo: DecodedPhoto | null = null;
  try {
    photo = await tools.decode(file);
    const size = fitWithin(photo.width, photo.height);
    if (!size) return file;
    let blob = await tools.encode(photo, size, "image/webp", PHOTO_QUALITY);
    // Safari no codifica WebP y devuelve PNG, que pesa más que la original.
    if (!blob || blob.type !== "image/webp")
      blob = await tools.encode(photo, size, "image/jpeg", PHOTO_QUALITY);
    if (!blob || (blob.type !== "image/webp" && blob.type !== "image/jpeg")) return file;
    const candidate = new File([blob], photoFileName(file.name, blob.type), {
      type: blob.type,
      lastModified: file.lastModified
    });
    return pickLighterPhoto(file, candidate);
  } catch {
    return file;
  } finally {
    photo?.close?.();
  }
}

export function fitsUploadLimit(file: File) {
  return file.size > 0 && file.size <= MAX_REPAIR_IMAGE_BYTES;
}

// <img> ya respeta la orientación EXIF del celular, así la foto no queda acostada.
const browserPhotoTools: PhotoTools = {
  async decode(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        source: image,
        close: () => URL.revokeObjectURL(url)
      };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  },
  encode(photo, size, type, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return Promise.resolve(null);
    // Fondo blanco: un PNG con transparencia no queda negro al pasar a JPEG.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(photo.source as CanvasImageSource, 0, 0, size.width, size.height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }
};
