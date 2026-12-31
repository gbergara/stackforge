/** The game's version, from package.json (set by the release workflow). */
declare const __APP_VERSION__: string;

/** [#321] The rules on the Dzygar kernel, built by scripts/build-dzygar.sh and packed by vite.config.ts. */
declare module "virtual:dzygar" {
  export interface DzygarGame {
    start(init: Uint8Array): void;
    command(bytes: Uint8Array): void;
    advance(): Uint8Array;
    query(kind: number, args?: Uint8Array): Uint8Array;
    tick(): number;
  }
  export function loadDzygar(wasm: ArrayBuffer): Promise<DzygarGame>;
  /** gzip in base64; empty when it hasn't been built */
  export const packed: string;
}
