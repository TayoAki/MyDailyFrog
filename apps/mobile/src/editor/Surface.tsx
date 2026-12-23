import { colors, PAGE_H, PAGE_W, templatePrims, type PageElement } from '@frog/core';
import { Canvas, Group, Picture, RoundedRect, type SkPicture } from '@shopify/react-native-skia';
import { useLayoutEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue } from 'react-native-reanimated';
import type { ImageSource } from '@/draw/Prims';
import { pagePicture, paperPicture } from '@/draw/skia';
import { useSupplies } from '@/draw/supplies';
import type { Camera } from './camera';
import type { Editor } from './editor';
import { useInk } from './ink';
import { usePresses } from './presses';
import { useDrawn, useEditor, usePage } from './useEditor';

export interface SurfaceProps {
  editor: Editor;
  camera: Camera;
  image: ImageSource;
}

const PAPER = { x: 0, y: 0, width: PAGE_W, height: PAGE_H };

function Elements({ picture, elements, onShown }: { picture: SkPicture; elements: PageElement[]; onShown: (elements: PageElement[]) => void }) {
  // Skia has the new picture by the time this runs.
  useLayoutEffect(() => onShown(elements), [elements, onShown]);
  return <Picture picture={picture} />;
}

/** The paper on phones and tablets: one canvas, on which a finger draws without waiting for the rest of the app. */
export function Surface({ editor, camera, image }: SurfaceProps) {
  const page = usePage(editor);
  const elements = useDrawn(editor);
  const hidden = useEditor(editor, (s) => s.editing?.id);
  const supplies = useSupplies(image);
  const template = page?.template ?? 'blank';
  const paper = useMemo(() => paperPicture(templatePrims(template), supplies), [template, supplies]);
  const picture = useMemo(() => pagePicture(elements, hidden, supplies), [elements, hidden, supplies]);
  const ink = useInk(editor);
  const gesture = usePresses(editor, camera, ink);
  const { tx, ty, scale } = camera;
  const place = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }]);
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} testID="paper" style={StyleSheet.absoluteFill}>
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Group transform={place}>
            <RoundedRect {...PAPER} r={4} color={colors.white} />
            <Group clip={PAPER}>
              <Picture picture={paper} />
              <Elements picture={picture} elements={elements} onShown={ink.shown} />
              <Picture picture={ink.picture} />
            </Group>
          </Group>
        </Canvas>
      </View>
    </GestureDetector>
  );
}
