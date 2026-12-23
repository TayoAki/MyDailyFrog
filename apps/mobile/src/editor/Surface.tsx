import { View } from 'react-native';
import type { ImageSource } from '@/draw/Prims';
import type { Camera } from './camera';
import type { Editor } from './editor';

export interface SurfaceProps {
  editor: Editor;
  camera: Camera;
  image: ImageSource;
}

export function Surface(_: SurfaceProps) {
  return <View />;
}
