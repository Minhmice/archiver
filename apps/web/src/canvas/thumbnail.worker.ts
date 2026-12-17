export interface DecodeRequest { id: number; blobs: Blob[]; tile: number }
export interface DecodeResponse {
  id: number;
  bitmap?: ImageBitmap;
  entries: Array<{ index: number; sx: number; sy: number; width: number; height: number }>;
  failed?: boolean;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<DecodeRequest>) => void) | null;
  postMessage: (message: DecodeResponse, transfer?: Transferable[]) => void;
};

scope.onmessage = ({ data }) => { void pack(data); };

async function pack({ id, blobs, tile }: DecodeRequest) {
  let canvas: OffscreenCanvas | undefined;
  try {
    const columns = Math.ceil(Math.sqrt(blobs.length));
    canvas = new OffscreenCanvas(columns * tile, Math.ceil(blobs.length / columns) * tile);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("OffscreenCanvas 2D unavailable");
    context.imageSmoothingQuality = "high";
    const entries: DecodeResponse["entries"] = [];
    // Independent slots allow out-of-order completion without holding a batch of bitmaps.
    let next = 0;
    const decode = async () => {
      while (next < blobs.length) {
        const index = next++;
        let image: ImageBitmap;
        try { image = await createImageBitmap(blobs[index]); }
        catch { continue; }
        try {
          const scale = tile / Math.max(image.width, image.height);
          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));
          const sx = (index % columns) * tile;
          const sy = Math.floor(index / columns) * tile;
          context.drawImage(image, sx, sy, width, height);
          entries.push({ index, sx, sy, width, height });
        } finally { image.close(); }
      }
    };
    const lanes = await Promise.allSettled(Array.from({ length: Math.min(4, blobs.length) }, decode));
    for (const lane of lanes) if (lane.status === "rejected") throw lane.reason;
    if (!entries.length) {
      scope.postMessage({ id, entries });
      return;
    }
    const bitmap = canvas.transferToImageBitmap();
    try { scope.postMessage({ id, bitmap, entries }, [bitmap]); }
    catch (error) { bitmap.close(); throw error; }
  } catch {
    scope.postMessage({ id, entries: [], failed: true });
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
  }
}
