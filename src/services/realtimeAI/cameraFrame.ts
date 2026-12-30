import type { CameraFrame } from '../../types/realtime';

export async function cameraFrame(image: Blob): Promise<CameraFrame> {
  const bytes = new Uint8Array(await image.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return { id: crypto.randomUUID(), capturedAt: Date.now(), data: btoa(binary) };
}
