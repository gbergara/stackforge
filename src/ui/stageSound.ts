// [#414] The sound of a live event, made in code: a murmur, applause, drums and chimes. Nothing plays until you go on stage.
export class StageSound {
  private ac: AudioContext | null = null;
  private clapG?: GainNode;
  private roomG?: GainNode;
  constructor(public muted: boolean) {}
  start() {
    if (this.ac || typeof AudioContext === "undefined") return;
    const ac = new AudioContext(),
      claps = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate),
      hum = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate),
      c = claps.getChannelData(0),
      h = hum.getChannelData(0);
    for (let i = 0; i < 1500; i++) {
      const at = Math.floor(Math.random() * (c.length - 900)),
        v = 0.15 + Math.random() * 0.5;
      for (let k = 0; k < 900; k++) c[at + k] += (Math.random() * 2 - 1) * v * Math.exp(-k / 130);
    }
    let low = 0;
    for (let i = 0; i < h.length; i++) {
      low = low * 0.985 + (Math.random() * 2 - 1) * 0.05;
      h[i] = low;
    }
    const loop = (b: AudioBuffer, f: number, v: number) => {
      const s = ac.createBufferSource(),
        q = ac.createBiquadFilter(),
        g = ac.createGain();
      s.buffer = b;
      s.loop = true;
      q.type = "bandpass";
      q.frequency.value = f;
      q.Q.value = 0.5;
      g.gain.value = v;
      s.connect(q).connect(g).connect(ac.destination);
      s.start();
      return g;
    };
    this.ac = ac;
    this.clapG = loop(claps, 1500, 0);
    this.roomG = loop(hum, 420, this.muted ? 0 : 0.25);
  }
  mute(v: boolean) {
    this.muted = v;
    if (!this.ac) return;
    this.clapG!.gain.cancelScheduledValues(0);
    this.clapG!.gain.value = 0;
    this.roomG!.gain.value = v ? 0 : 0.25;
  }
  clap(v: number, secs: number) {
    if (!this.ac || this.muted) return;
    const t = this.ac.currentTime,
      g = this.clapG!.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(v, t, 0.12);
    g.setTargetAtTime(0, t + secs, 0.7);
  }
  tone(f: number, len: number, type: OscillatorType = "sine", v = 0.12, to = f, wait = 0) {
    if (!this.ac || this.muted) return;
    const o = this.ac.createOscillator(),
      g = this.ac.createGain(),
      t = this.ac.currentTime + wait;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.ac.destination);
    o.start(t);
    o.stop(t + len);
  }
  chord() {
    for (const [i, f] of [262, 330, 392, 523].entries()) this.tone(f, 1.6, "triangle", 0.09, f, i * 0.07);
  }
  drums() {
    for (let i = 0; i < 16; i++) this.tone(110, 0.09, "triangle", 0.1 + i * 0.008, 110, i * 0.12);
  }
  stop() {
    void this.ac?.close();
    this.ac = null;
  }
}
