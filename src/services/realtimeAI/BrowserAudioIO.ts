const inputRate = 16000;
const outputRate = 24000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export class BrowserAudioIO {
  private inputStream?: MediaStream;
  private inputContext?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private worklet?: AudioWorkletNode;
  private sink?: GainNode;
  private outputContext?: AudioContext;
  private nextStart = 0;
  private playbackGeneration = 0;
  private playing = new Set<AudioBufferSourceNode>();

  async startInput(onChunk: (base64: string) => void): Promise<void> {
    if (this.inputStream) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires a supported browser and secure origin.');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    try {
      const context = new AudioContext();
      await context.audioWorklet.addModule('/pcm-worklet.js');
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(context, 'pcm-capture');
      const sink = context.createGain();
      sink.gain.value = 0;
      worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const samples = event.data;
        const ratio = context.sampleRate / inputRate;
        const pcm = new Int16Array(Math.floor(samples.length / ratio));
        for (let i = 0; i < pcm.length; i++) {
          const sample = Math.max(-1, Math.min(1, samples[Math.floor(i * ratio)]));
          pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        }
        onChunk(toBase64(new Uint8Array(pcm.buffer)));
      };
      source.connect(worklet).connect(sink).connect(context.destination);
      this.inputStream = stream;
      this.inputContext = context;
      this.source = source;
      this.worklet = worklet;
      this.sink = sink;
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      throw error;
    }
  }

  async stopInput(): Promise<void> {
    this.worklet?.disconnect();
    this.source?.disconnect();
    this.sink?.disconnect();
    this.inputStream?.getTracks().forEach((track) => track.stop());
    await this.inputContext?.close();
    this.inputStream = undefined;
    this.inputContext = undefined;
    this.source = undefined;
    this.worklet = undefined;
    this.sink = undefined;
  }

  async unlockOutput(): Promise<void> {
    this.outputContext ??= new AudioContext();
    await this.outputContext.resume();
  }

  async play(base64: string): Promise<void> {
    const context = this.outputContext;
    if (!context) return;
    const generation = this.playbackGeneration;
    if (context.state === 'suspended') await context.resume();
    if (generation !== this.playbackGeneration || context.state !== 'running') return;
    const binary = atob(base64);
    const count = Math.floor(binary.length / 2);
    if (!count) return;
    const audio = context.createBuffer(1, count, outputRate);
    const samples = audio.getChannelData(0);
    for (let i = 0; i < count; i++) {
      const value = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
      samples[i] = (value & 0x8000 ? value - 0x10000 : value) / 0x8000;
    }
    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(context.destination);
    source.onended = () => this.playing.delete(source);
    this.playing.add(source);
    const start = Math.max(context.currentTime + 0.02, this.nextStart);
    source.start(start);
    this.nextStart = start + audio.duration;
  }

  interrupt(): void {
    this.playbackGeneration += 1;
    for (const source of this.playing) { try { source.stop(); } catch { /* Already ended. */ } }
    this.playing.clear();
    this.nextStart = 0;
  }

  async close(): Promise<void> {
    this.interrupt();
    await this.stopInput();
    await this.outputContext?.close();
    this.outputContext = undefined;
  }
}
