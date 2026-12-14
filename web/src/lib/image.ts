/**
 * Thu nhỏ ảnh chụp trên máy (thường 4–12 MB) trước khi tải lên: cạnh dài tối đa `max` điểm ảnh, nén WebP
 * (trình duyệt không nén được WebP thì JPEG). Ảnh xoay theo EXIF được xoay đúng chiều luôn.
 */
export async function shrinkImage(file: File, max = 2400, quality = 0.85): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("Không đọc được ảnh này, chọn ảnh JPG hoặc PNG");
  });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = (type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, quality));
  const webp = await blob("image/webp");
  // Safari cũ không xuất WebP mà trả PNG: dùng JPEG cho nhẹ
  const out = webp?.type === "image/webp" ? webp : await blob("image/jpeg");
  if (!out) throw new Error("Không nén được ảnh");
  return out;
}

/** Gửi ảnh dạng nhị phân, nhận JSON như api.post. */
export async function uploadImage<T>(url: string, body: Blob): Promise<T> {
  const res = await fetch(`/api${url}`, { method: "POST", credentials: "include", headers: { "Content-Type": body.type }, body }).catch(() => {
    throw new Error("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Lỗi ${res.status}`);
  return data as T;
}
