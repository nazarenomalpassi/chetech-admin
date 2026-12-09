import { describe, expect, it, vi } from "vitest";
import {
  fitWithin,
  fitsUploadLimit,
  photoFileName,
  pickLighterPhoto,
  shrinkRepairPhoto,
  type PhotoTools
} from "./shrink-photo";

const MB = 1024 * 1024;
const photo = (size: number, type = "image/jpeg", name = "IMG_1234.JPG") =>
  new File([new Uint8Array(size)], name, { type, lastModified: 1_700_000_000_000 });

function fakeTools(
  encoded: Record<string, { size: number; type?: string } | null>,
  dims = { width: 4032, height: 3024 }
) {
  const close = vi.fn();
  const encode = vi.fn(async (_photo, _size, type: string) => {
    const result = encoded[type];
    if (!result) return null;
    return new Blob([new Uint8Array(result.size)], { type: result.type ?? type });
  });
  const tools: PhotoTools = {
    decode: vi.fn(async () => ({ ...dims, source: {}, close })),
    encode
  };
  return { tools, encode, close };
}

describe("fitWithin", () => {
  it("achica el lado mayor a 1600 px y mantiene la proporción", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
  });

  it("no agranda una foto chica", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("descarta medidas inválidas", () => {
    expect(fitWithin(0, 600)).toBeNull();
    expect(fitWithin(Number.NaN, 600)).toBeNull();
  });
});

describe("photoFileName", () => {
  it("cambia la extensión según el formato final", () => {
    expect(photoFileName("IMG_1234.JPG", "image/webp")).toBe("IMG_1234.webp");
    expect(photoFileName("captura.png", "image/jpeg")).toBe("captura.jpg");
    expect(photoFileName("sin-extension", "image/webp")).toBe("sin-extension.webp");
    expect(photoFileName(".png", "image/webp")).toBe("foto.webp");
  });
});

describe("pickLighterPhoto", () => {
  it("se queda con la más liviana", () => {
    const original = photo(3 * MB);
    const lighter = photo(300 * 1024, "image/webp", "a.webp");
    expect(pickLighterPhoto(original, lighter)).toBe(lighter);
    expect(pickLighterPhoto(lighter, original)).toBe(lighter);
    expect(pickLighterPhoto(original, null)).toBe(original);
  });
});

describe("shrinkRepairPhoto", () => {
  it("sube la foto del celular en WebP de 1600 px", async () => {
    const { tools, encode, close } = fakeTools({ "image/webp": { size: 280 * 1024 } });
    const result = await shrinkRepairPhoto(photo(5 * MB), tools);
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("IMG_1234.webp");
    expect(result.size).toBe(280 * 1024);
    expect(encode).toHaveBeenCalledWith(
      expect.anything(),
      { width: 1600, height: 1200 },
      "image/webp",
      0.82
    );
    expect(close).toHaveBeenCalledOnce();
    expect(fitsUploadLimit(result)).toBe(true);
  });

  it("usa JPEG cuando el navegador no codifica WebP (Safari devuelve PNG)", async () => {
    const { tools, encode } = fakeTools({
      "image/webp": { size: 2 * MB, type: "image/png" },
      "image/jpeg": { size: 350 * 1024 }
    });
    const result = await shrinkRepairPhoto(photo(4 * MB), tools);
    expect(encode).toHaveBeenCalledTimes(2);
    expect(result.type).toBe("image/jpeg");
    expect(result.name).toBe("IMG_1234.jpg");
  });

  it("sube la original si achicarla no la hace más liviana", async () => {
    const original = photo(200 * 1024);
    const { tools } = fakeTools({ "image/webp": { size: 250 * 1024 } });
    expect(await shrinkRepairPhoto(original, tools)).toBe(original);
  });

  it("sube la original si el navegador no puede leer la foto", async () => {
    const original = photo(3 * MB);
    const tools: PhotoTools = {
      decode: vi.fn(async () => {
        throw new Error("decode");
      }),
      encode: vi.fn()
    };
    expect(await shrinkRepairPhoto(original, tools)).toBe(original);
    expect(tools.encode).not.toHaveBeenCalled();
  });

  it("sube la original si no hay formato de salida", async () => {
    const original = photo(3 * MB);
    const { tools, close } = fakeTools({});
    expect(await shrinkRepairPhoto(original, tools)).toBe(original);
    expect(close).toHaveBeenCalledOnce();
  });

  it("no toca archivos que no son fotos aceptadas", async () => {
    const pdf = photo(MB, "application/pdf", "presupuesto.pdf");
    const { tools } = fakeTools({ "image/webp": { size: 10 } });
    expect(await shrinkRepairPhoto(pdf, tools)).toBe(pdf);
    expect(tools.decode).not.toHaveBeenCalled();
  });

  it("deja pasar una foto de más de 4 MB solo si queda debajo del límite", async () => {
    const { tools } = fakeTools({ "image/webp": { size: 4.5 * MB } });
    const result = await shrinkRepairPhoto(photo(9 * MB), tools);
    expect(result.size).toBe(4.5 * MB);
    expect(fitsUploadLimit(result)).toBe(false);
  });
});
