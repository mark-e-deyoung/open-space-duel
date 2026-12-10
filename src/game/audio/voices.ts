/** Own every scheduled voice so a hidden tab cannot replay a queued note on return. */
export class AudioVoiceRegistry {
  private voices = new Map<OscillatorNode, GainNode>();

  get size(): number {
    return this.voices.size;
  }

  add(osc: OscillatorNode, gain: GainNode): void {
    this.voices.set(osc, gain);
    osc.onended = () => this.release(osc);
  }

  release(osc: OscillatorNode): void {
    const gain = this.voices.get(osc);
    if (!gain) return;
    this.voices.delete(osc);
    osc.onended = null;
    gain.disconnect();
    osc.disconnect();
  }

  stopAll(): void {
    for (const osc of this.voices.keys()) {
      // Disconnect first, including notes whose start time is in the future.
      this.release(osc);
      try {
        osc.stop();
      } catch {
        // A voice may already have ended or not have started.
      }
    }
  }
}
