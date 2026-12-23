import { Image, type ImageStyle, type StyleProp } from 'react-native';

export function Pip({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={require('@/assets/pip.png')} style={[{ width: size, height: size }, style]} resizeMode="contain" alt="" aria-hidden />;
}
