import { View } from 'react-native';
import type { Editor } from '@/editor/editor';
import { T } from '@/ui/Text';

export function VoiceNotes({ editor }: { editor: Editor }) {
  return (
    <View>
      <T>{editor.state.panel}</T>
    </View>
  );
}
