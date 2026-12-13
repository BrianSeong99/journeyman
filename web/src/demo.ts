import type { Bounty, Info, LedgerEvent } from "./api";
import recording from "./recording.json";

/**
 * Replays a recorded run of the company demo, for showing the front end without
 * a server (VITE_DEMO=1). The recording comes from `RECORD=... npm run demo:company`:
 * the real server on a local chain, so the records are real but the money is not.
 */
interface Frame {
  dt: number;
  event: Omit<LedgerEvent, "id" | "at">;
  bounties: Bounty[];
}
const rec = recording as unknown as { repo: string; info: Info; frames: Frame[] };
export const demoInfo: Info = rec.info;

const speed = Math.max(0.25, Number(new URLSearchParams(location.search).get("speed") ?? 1) || 1);

/** Plays the recording, then starts over. Returns a stop function. */
export function playDemo(onChange: (bounties: Bounty[], events: LedgerEvent[]) => void) {
  let timer: ReturnType<typeof setTimeout>;
  let eventId = 1;
  let bounties = new Map<string, Bounty>();
  let events: LedgerEvent[] = [];
  let i = 0;

  const tick = () => {
    if (i >= rec.frames.length) {
      timer = setTimeout(() => {
        bounties = new Map();
        events = [];
        i = 0;
        eventId = 1;
        onChange([], []);
        tick();
      }, 9000);
      return;
    }
    const frame = rec.frames[i++]!;
    timer = setTimeout(
      () => {
        for (const b of frame.bounties) bounties.set(b.bountyId, b);
        if (frame.event.kind === "withdrawn" && frame.event.bountyId) bounties.delete(frame.event.bountyId);
        events = [...events, { id: eventId++, at: Date.now(), ...frame.event }].slice(-200);
        onChange([...bounties.values()], events);
        tick();
      },
      Math.min(4000, Math.max(60, frame.dt)) / speed,
    );
  };
  timer = setTimeout(tick, 1200);
  return () => clearTimeout(timer);
}
