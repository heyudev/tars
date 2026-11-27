export interface Clock {
  nowMs(): number;
}

export class SystemClock implements Clock {
  nowMs(): number {
    return Date.now();
  }
}

/**
 * Deterministic clock used by unit tests and offline historical replay.
 */
export class VirtualClock implements Clock {
  private currentMs: number;

  constructor(initialMs: number) {
    this.currentMs = initialMs;
  }

  nowMs(): number {
    return this.currentMs;
  }

  setMs(nextMs: number): void {
    if (nextMs < this.currentMs) {
      throw new RangeError(
        `VirtualClock cannot move backwards (${nextMs} < ${this.currentMs})`,
      );
    }
    this.currentMs = nextMs;
  }

  advanceByMs(deltaMs: number): void {
    if (deltaMs < 0) {
      throw new RangeError(`VirtualClock delta must be non-negative (${deltaMs})`);
    }
    this.currentMs += deltaMs;
  }
}
