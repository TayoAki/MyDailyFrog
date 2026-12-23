import { colors } from '@frog/core';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/ui/Button';
import { Pip } from '@/ui/Pip';
import { T } from '@/ui/Text';

export default function NotFound() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.shelf }}>
      <Pip size={140} />
      <T heading={1} font="serif" bold size={34} center>
        This page hopped away
      </T>
      <T color={colors.muted} center>
        The address does not lead anywhere.
      </T>
      <Button kind="primary" label="Go to your shelf" onPress={() => router.replace('/')} />
    </View>
  );
}
