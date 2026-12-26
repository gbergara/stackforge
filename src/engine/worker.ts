// [#321] Simulation worker entrypoint. The UI bridge sends requests with the protocol in workerProtocol.ts.
import { createWorkerEngine } from "./workerEngine";

const scope = globalThis as unknown as { postMessage: (msg: unknown) => void; onmessage: ((e: { data: unknown }) => void) | null };
const engine = createWorkerEngine((msg) => scope.postMessage(msg));
scope.onmessage = (e) => engine.handle(e.data as never);
