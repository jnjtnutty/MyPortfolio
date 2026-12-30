const FADE = 0.2;
const LOOP = 30;

export default class RecordAudio {
  private context: AudioContext | null = null;
  private id: string | null = null;
  private voice: { source: AudioBufferSourceNode; gain: GainNode; start: number } | null = null;
  buffers = new Map<string, Promise<AudioBuffer>>();
  revision = 0;
  offset = 0;

  async load(id: string) {
    const response = await fetch("/music/" + id + ".mp3");
    if (!response.ok) throw new Error("Track unavailable");
    return this.context!.decodeAudioData(await response.arrayBuffer());
  }

  async play(id: string, onError: () => void) {
    this.pause();
    if (id !== this.id) this.offset = 0;
    this.id = id;
    const request = this.revision;
    try {
      this.context ??= new AudioContext();
      const context = this.context;
      const resumed = context.resume();
      if (!this.buffers.has(id)) {
        this.buffers.set(id, this.load(id).catch(error => {
          this.buffers.delete(id);
          throw error;
        }));
      }
      const [buffer] = await Promise.all([this.buffers.get(id)!, resumed]);
      if (request !== this.revision) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.loopEnd = LOOP;
      source.connect(gain).connect(context.destination);
      const now = context.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + FADE);
      source.start(now, this.offset);
      this.voice = { source, gain, start: now };
    } catch {
      if (request === this.revision) onError();
    }
  }

  pause() {
    this.revision++;
    if (!this.voice) return;
    const { source, gain, start } = this.voice;
    this.voice = null;
    const now = this.context!.currentTime;
    const elapsed = now - start;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Math.min(1, elapsed / FADE), now);
    gain.gain.linearRampToValueAtTime(0, now + FADE);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.stop(now + FADE);
    this.offset = (this.offset + elapsed + FADE) % LOOP;
  }

  close() {
    this.pause();
    this.offset = 0;
    this.id = null;
  }

  dispose() {
    this.close();
    this.context?.close();
    this.context = null;
    this.buffers.clear();
  }
}
