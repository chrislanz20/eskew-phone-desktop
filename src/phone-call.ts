// The one place that knows whether the phone page rings or is in a call. The recovery rules, the closing
// question, the microphone rule and the bar all ask here, each time they need it: nobody keeps a copy.
//
// The page says so itself (preload.ts): incomingCall when it rings, callEnded when the ringing stops (also
// because it was answered), setCallActive(true) every 30 seconds while it rings or talks, and false after.
// A page that is gone takes its call with it, and can't say that any more: see gone().

export type Call = "ringing" | "call" | null;

export class PhoneCall {
  private rings = false;
  private rangAt = 0;
  private said = false;
  private saidAt = 0;

  /** `ttl`: after so long without a word from the page, the call is over. */
  constructor(private readonly ttl: number, private readonly clock: () => number = () => Date.now()) {}

  ring(): void {
    this.rings = true;
    this.rangAt = this.clock();
  }

  ringOver(): void {
    this.rings = false;
  }

  /** The page's own word for it. Returns what it said last. */
  heard(active: boolean): boolean {
    const was = this.said;
    this.said = active;
    if (active) this.saidAt = this.clock();
    else this.rings = false;
    return was;
  }

  /** The page crashed, or another one took its place. */
  gone(): void {
    this.said = this.rings = false;
  }

  /** The page said it rings or talks, and not too long ago. */
  get active(): boolean {
    return this.said && this.clock() - this.saidAt < this.ttl;
  }

  get now(): Call {
    if (this.rings && this.clock() - Math.max(this.rangAt, this.saidAt) < this.ttl) return "ringing";
    return this.active ? "call" : null;
  }
}
