import { ApiError } from '../../src/data/api';

/** Stands in for a microphone. Tests decide what it hears. */
let sound: ((samples: Float32Array, rate: number) => void) | null = null;
let lost: ((why: string) => void) | null = null;
export const mic = {
  allowed: true,
  get open() {
    return sound !== null;
  },
  /** A few syllables, or silence. */
  hear(seconds: number, loud = 0.2) {
    const samples = new Float32Array(seconds * 16_000);
    for (let i = 0; i < samples.length; i++) samples[i] = loud * Math.max(0.05, Math.sin(i / 640)) * Math.sin(i / 14) + 0.0005 * Math.sin(i * 12.9);
    sound?.(samples, 16_000);
  },
  lose(why: string) {
    sound = null;
    lost?.(why);
  },
};

export async function openMicrophone(onSound: (samples: Float32Array, rate: number) => void, onLost: (why: string) => void) {
  if (!mic.allowed) throw new ApiError('Allow the microphone.', 0, 'no_microphone');
  sound = onSound;
  lost = onLost;
  return {
    stop: () => {
      sound = null;
    },
  };
}
