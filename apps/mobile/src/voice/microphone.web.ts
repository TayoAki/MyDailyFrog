import { ApiError } from '@/data/api';
import type { Microphone } from './microphone';

const LOST_AFTER = 4000;

function explain(error: unknown): ApiError {
  const name = error instanceof DOMException ? error.name : '';
  const text =
    name === 'NotAllowedError'
      ? 'Allow the microphone for this page in your browser, then try again.'
      : name === 'NotFoundError' || name === 'OverconstrainedError'
        ? 'No microphone was found. Connect one, then try again.'
        : 'The microphone did not start. Another app may be using it.';
  return new ApiError(text, 0, 'no_microphone');
}

/** Starts listening. `onLost` is called when it ended by itself, for example because a headset was unplugged. */
export async function openMicrophone(onSound: (samples: Float32Array, rate: number) => void, onLost: (why: string) => void): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia) throw new ApiError('Browsers only allow recording on pages with an address that starts with https.', 0, 'no_microphone');
  let media: MediaStream;
  try {
    // Without echo cancellation it also hears a lecture that this computer plays.
    media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    throw explain(error);
  }

  const context = new AudioContext();
  let last = Date.now();
  let open = true;
  let awake: WakeLockSentinel | null = null;
  // The screen lock ends whenever the page is hidden.
  const stayAwake = () => {
    if (document.visibilityState !== 'visible') return;
    navigator.wakeLock?.request('screen').then(
      (lock) => {
        if (open) awake = lock;
        else void lock.release();
      },
      () => {},
    );
  };
  // What was said in the last seconds is not stored yet.
  const hold = (e: BeforeUnloadEvent) => e.preventDefault();

  const stop = () => {
    if (!open) return;
    open = false;
    clearInterval(watch);
    document.removeEventListener('visibilitychange', stayAwake);
    window.removeEventListener('beforeunload', hold);
    for (const track of media.getTracks()) track.stop();
    void context.close().catch(() => {});
    void awake?.release().catch(() => {});
  };
  const lose = (why: string) => {
    if (!open) return;
    stop();
    onLost(why);
  };
  const watch = setInterval(() => {
    if (Date.now() - last > LOST_AFTER) lose('The recording is paused, because something else used the microphone.');
  }, 1000);
  media.getAudioTracks()[0]!.onended = () => lose('The recording is paused, because the microphone was disconnected.');
  document.addEventListener('visibilitychange', stayAwake);
  window.addEventListener('beforeunload', hold);

  try {
    await context.audioWorklet.addModule('/microphone.js');
    const node = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (!open) return;
      last = Date.now();
      onSound(data, context.sampleRate);
    };
    context.createMediaStreamSource(media).connect(node);
    await context.resume();
  } catch (error) {
    stop();
    throw explain(error);
  }
  last = Date.now();
  stayAwake();
  return { stop };
}
