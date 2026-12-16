export class AudioManager {
  enabled = true;
  private context: AudioContext | null = null;

  unlock(): void {
    if (!this.enabled) return;
    this.context ??= new AudioContext();
    if (this.context.state === "suspended") {
      void this.context.resume().catch((error: unknown) => {
        console.warn("Could not resume audio context.", error);
      });
    }
  }

  play(frequency: number, duration = 0.055, volume = 0.035): void {
    if (!this.enabled) return;
    this.unlock();
    const context = this.context;
    if (!context || context.state !== "running") return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + duration);
  }

  dispose(): void {
    if (this.context && this.context.state !== "closed") {
      void this.context.close().catch((error: unknown) => {
        console.warn("Could not close audio context.", error);
      });
    }
    this.context = null;
  }
}
