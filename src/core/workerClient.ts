import { EditParams } from '../types/editor';
import { processImageData } from './colorEngine';
import type { WorkerResponse } from './imageWorker';

/**
 * Chuyển tác vụ xử lý pixel nặng sang Web Worker để không khóa giao diện.
 * Tự động fallback mượt sang main thread nếu Worker lỗi hoặc không khởi tạo được,
 * đảm bảo ảnh và Histogram LUÔN cập nhật 100% khi người dùng kéo thanh trượt.
 */
class ImageWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<
    number,
    {
      resolve: (img: ImageData) => void;
      source: ImageData;
      params: EditParams;
      options?: { skipGrain?: boolean };
    }
  >();
  private initialized = false;
  private workerBroken = false;

  private ensureWorker(): Worker | null {
    if (this.workerBroken) return null;
    if (this.initialized) return this.worker;
    this.initialized = true;
    if (typeof Worker === 'undefined') {
      this.workerBroken = true;
      return null;
    }

    try {
      const w = new Worker(new URL('./imageWorker.ts', import.meta.url), {
        type: 'module',
      });
      w.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const { id, width, height, buffer } = event.data;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        entry.resolve(new ImageData(new Uint8ClampedArray(buffer), width, height));
      };
      w.onerror = () => {
        // Fallback ngay toàn bộ tác vụ đang chờ sang main thread thay vì nuốt lỗi
        this.workerBroken = true;
        this.worker = null;
        const items = Array.from(this.pending.values());
        this.pending.clear();
        for (const item of items) {
          item.resolve(processImageData(item.source, item.params, item.options));
        }
      };
      this.worker = w;
    } catch {
      this.workerBroken = true;
      this.worker = null;
    }
    return this.worker;
  }

  /**
   * Xử lý đồng bộ trực tiếp trên main thread cho ảnh preview nhỏ khi đang kéo thanh trượt (60fps tức thì).
   */
  processSync(
    source: ImageData,
    params: EditParams,
    options?: { skipGrain?: boolean }
  ): ImageData {
    return processImageData(source, params, options);
  }

  processAsync(
    source: ImageData,
    params: EditParams,
    options?: { skipGrain?: boolean }
  ): Promise<ImageData> {
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.resolve(processImageData(source, params, options));
    }

    const id = ++this.reqId;
    // Sao chép buffer để giữ nguyên ImageData gốc cho các lần kéo tiếp theo
    const copy = new Uint8ClampedArray(source.data);
    return new Promise<ImageData>((resolve) => {
      this.pending.set(id, { resolve, source, params, options });
      try {
        worker.postMessage(
          {
            id,
            width: source.width,
            height: source.height,
            buffer: copy.buffer,
            params,
            skipGrain: options?.skipGrain,
          },
          [copy.buffer]
        );
      } catch {
        this.pending.delete(id);
        this.workerBroken = true;
        this.worker = null;
        resolve(processImageData(source, params, options));
      }
    });
  }
}

export const imageWorkerClient = new ImageWorkerClient();
