// [#321] Real browser worker transport for the engine client. Vite inlines the worker module, so the single-file
// hosted/standalone build keeps working without a separate asset request.
import WorkerCtor from "../engine/worker?worker&inline";
import { createWorkerClient, type EngineClient, type EngineTransport } from "../engine/workerClient";
import type { WorkerReply } from "../engine/workerProtocol";

export function createBrowserEngineClient(onCrash?: (message: string) => void): EngineClient | null {
  if (typeof Worker === "undefined") return null;
  try {
    // Vite's inline worker wrapper revokes the blob URL in a finally block. Some browsers still fetch the worker
    // script asynchronously, so hold the URL until the first message or error instead of revoking it immediately.
    const originalRevoke = URL.revokeObjectURL.bind(URL);
    const held: string[] = [];
    URL.revokeObjectURL = (u: string) => {
      held.push(u);
    };
    let worker: Worker;
    try {
      worker = new WorkerCtor();
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
    const revokeHeld = () => {
      for (const u of held.splice(0)) {
        try {
          originalRevoke(u);
        } catch {
          /* already revoked */
        }
      }
    };
    let disposed = false,
      failed = false;
    const expiry = setTimeout(revokeHeld, 60000);
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(expiry);
      revokeHeld();
      worker.terminate();
    };
    const errorHandlers = new Set<(message: string) => void>();
    const fail = (message: string) => {
      if (disposed || failed) return;
      failed = true;
      clearTimeout(expiry);
      for (const h of errorHandlers) h(message);
      cleanup();
      onCrash?.(message);
    };
    const transport: EngineTransport = {
      send: (msg) => {
        if (!disposed) worker.postMessage(msg);
      },
      subscribe: (handler) => {
        const onMessage = (ev: MessageEvent) => {
          revokeHeld();
          if (!disposed) handler(ev.data as WorkerReply);
        };
        const onError = (ev: ErrorEvent) => fail(ev.message || "worker error");
        const onMessageError = () => fail("worker message error");
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
        worker.addEventListener("messageerror", onMessageError);
        return () => {
          worker.removeEventListener("message", onMessage);
          worker.removeEventListener("error", onError);
          worker.removeEventListener("messageerror", onMessageError);
        };
      },
      subscribeError: (handler) => {
        errorHandlers.add(handler);
        return () => errorHandlers.delete(handler);
      },
    };
    const client = createWorkerClient(transport);
    return { ...client, dispose: cleanup };
  } catch {
    return null;
  }
}
