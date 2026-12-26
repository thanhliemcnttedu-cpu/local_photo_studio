import { EditParams } from '../types/editor';
import { processImageData } from './colorEngine';

export interface WorkerRequest {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  params: EditParams;
  skipGrain?: boolean;
}

export interface WorkerResponse {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, width, height, buffer, params, skipGrain } = event.data;
  const src = new ImageData(new Uint8ClampedArray(buffer), width, height);
  const out = processImageData(src, params, { skipGrain });
  const outBuf = out.data.buffer;
  (self as unknown as Worker).postMessage(
    { id, width: out.width, height: out.height, buffer: outBuf } satisfies WorkerResponse,
    [outBuf]
  );
};
