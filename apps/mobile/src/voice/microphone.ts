import { AudioModule, requestRecordingPermissionsAsync, type AudioStreamBuffer } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppState, Platform } from 'react-native';
import { ApiError } from '@/data/api';
import { RATE } from './speech';

export interface Microphone {
  stop(): void;
}

const AWAKE = 'voice';
/** Sound comes ten times a second. Without any for so long, something took the microphone away. */
const LOST_AFTER = 4000;

/**
 * Starts listening. `onLost` is called when it ended by itself.
 * iPhones and iPads go on listening while the app is in the background. Android does not allow that.
 */
export async function openMicrophone(onSound: (samples: Float32Array, rate: number) => void, onLost: (why: string) => void): Promise<Microphone> {
  const { granted } = await requestRecordingPermissionsAsync();
  if (!granted) throw new ApiError('Allow the microphone for My Daily Frog in the settings of your device, then try again.', 0, 'no_microphone');

  const stream = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: 'int16' });
  let last = Date.now();
  let open = true;
  const sound = stream.addListener('audioStreamBuffer', ({ data, sampleRate }: AudioStreamBuffer) => {
    if (!open) return;
    last = Date.now();
    const whole = new Int16Array(data);
    onSound(Float32Array.from(whole, (s) => s / 32768), sampleRate);
  });
  const stop = () => {
    if (!open) return;
    open = false;
    clearInterval(watch);
    app.remove();
    sound.remove();
    stream.stop();
    stream.release();
    deactivateKeepAwake(AWAKE).catch(() => {});
  };
  const lose = (why: string) => {
    if (!open) return;
    stop();
    onLost(why);
  };
  const watch = setInterval(() => {
    if (Date.now() - last > LOST_AFTER) lose('The recording is paused, because something else used the microphone.');
  }, 1000);
  const app = AppState.addEventListener('change', (state) => {
    if (Platform.OS === 'android' && state === 'background') lose('The recording is paused, because the app was in the background.');
  });

  try {
    await stream.start();
  } catch (error) {
    stop();
    console.warn(error);
    throw new ApiError('The microphone did not start. Another app may be using it.', 0, 'no_microphone');
  }
  last = Date.now();
  // A phone that falls asleep would end the recording.
  if (Platform.OS === 'android') activateKeepAwakeAsync(AWAKE).catch(() => {});
  return { stop };
}
