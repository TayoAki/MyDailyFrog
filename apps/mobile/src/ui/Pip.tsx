import { Image, type ImageStyle, type StyleProp } from 'react-native';

export function Pip({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  // Android only shrinks a picture to half its size well, so there is a second one for small frogs.
  const source = size > 64 ? require('@/assets/pip.png') : require('@/assets/pip-small.png');
  // With `alt`, even an empty one, Android would stop here when somebody moves around with the keys of a keyboard.
  return <Image source={source} style={[{ width: size, height: size }, style]} resizeMode="contain" aria-hidden />;
}
