import { colors, type ShapeKind } from '@frog/core';
import { useRef } from 'react';
import { Platform, ScrollView, View, type ViewInstance } from 'react-native';
import { hasCamera, takePicture } from '@/lib/pictures';
import { useFoot } from '@/ui/foot';
import { Icon, type IconName } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { complain, openPopover } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { useBook } from '@/data/useNotebook';
import type { Editor } from './editor';
import { useKeepFocus } from './keepFocus';
import { addPicture } from './paperMenu';
import { colorName, openColors, Swatch, TEXT_SIZES, widthMenu } from './styles';
import { paletteOf, pickColor, setTools, swapColor, useTools, type Tool } from './tools';
import { useEditor } from './useEditor';

/** A tool and its key. There are no keys to press on a phone. */
const withKey = (name: string, key: string): string => (Platform.OS === 'web' ? `${name} (${key})` : name);

const TOOLS: { tool: Tool; icon: IconName; tip: string }[] = [
  { tool: 'select', icon: 'cursor', tip: withKey('Select', 'V') },
  { tool: 'pen', icon: 'pen', tip: withKey('Pen', 'P') },
  { tool: 'highlighter', icon: 'highlighter', tip: withKey('Highlighter', 'H') },
  { tool: 'eraser', icon: 'eraser', tip: withKey('Eraser', 'E') },
  { tool: 'text', icon: 'text', tip: withKey('Text', 'T') },
  { tool: 'sticky', icon: 'sticky', tip: withKey('Sticky note', 'N') },
  { tool: 'shape', icon: 'shapes', tip: withKey('Shape', 'S') },
];

const SHAPES: { shape: ShapeKind; label: string }[] = [
  { shape: 'rect', label: 'Rectangle' },
  { shape: 'ellipse', label: 'Ellipse' },
  { shape: 'triangle', label: 'Triangle' },
  { shape: 'diamond', label: 'Diamond' },
  { shape: 'star', label: 'Star' },
  { shape: 'line', label: 'Line' },
  { shape: 'arrow', label: 'Arrow' },
];

export function chooseShape(editor: Editor, anchor: ViewInstance): void {
  const { shape } = useTools.getState();
  openMenu(
    anchor,
    SHAPES.map((s) => ({
      label: s.label,
      icon: s.shape,
      checked: s.shape === shape,
      run: () => {
        setTools({ shape: s.shape });
        editor.setTool('shape');
      },
    })),
    { width: 190 },
  );
}

function choosePicture(editor: Editor, anchor: ViewInstance): void {
  if (!hasCamera) return addPicture(editor);
  openMenu(anchor, [
    { label: 'Choose a picture', icon: 'image', run: () => addPicture(editor) },
    { label: 'Take a photo', icon: 'camera', run: () => void takePicture().then((p) => p && editor.addPicture(p)).catch(complain) },
  ]);
}

function Item({ icon, tip, on, size, disabled, onPress }: { icon: IconName; tip: string; on?: boolean; size: number; disabled?: boolean; onPress: (anchor: ViewInstance) => void }) {
  const node = useRef<ViewInstance>(null);
  return (
    <Press
      ref={node}
      tip={tip}
      aria-selected={on}
      disabled={disabled}
      onPress={() => onPress(node.current!)}
      hover={{ backgroundColor: on ? colors.mint : '#f1f6ed' }}
      style={{ width: size, height: 46, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.mint : 'transparent' }}>
      <Icon name={icon} size={24} />
    </Press>
  );
}

/** The tools, for the bar above the page and for the one at the bottom of a phone. */
function Tools({ editor, size }: { editor: Editor; size: number }) {
  const tool = useEditor(editor, (s) => s.tool);
  return (
    <>
      {TOOLS.map((t) => (
        <Item
          key={t.tool}
          icon={t.icon}
          tip={t.tip}
          size={size}
          on={tool === t.tool}
          onPress={(anchor) => {
            if (t.tool === 'shape') chooseShape(editor, anchor);
            else editor.setTool(t.tool);
          }}
        />
      ))}
      <Item icon="image" tip={withKey('Picture', 'I')} size={size} onPress={(anchor) => choosePicture(editor, anchor)} />
    </>
  );
}

export function UndoRedo({ editor, size = 48 }: { editor: Editor; size?: number }) {
  const undoable = useBook(editor.notebook, (s) => s.undoable > 0);
  const redoable = useBook(editor.notebook, (s) => s.redoable > 0);
  return (
    <>
      <Item icon="undo" tip="Undo" size={size} disabled={!undoable} onPress={() => editor.undo()} />
      <Item icon="redo" tip="Redo" size={size} disabled={!redoable} onPress={() => editor.redo()} />
    </>
  );
}

function sizeLabel(tool: Tool): string {
  const tools = useTools.getState();
  if (tool === 'eraser') return tools.eraser === 'part' ? 'Parts' : 'Strokes';
  if (tool === 'text') return String(tools.text.size);
  return `${tool === 'highlighter' ? tools.highlighter.width : tools.pen.width} px`;
}

function openSizes(tool: Tool, anchor: ViewInstance): void {
  const tools = useTools.getState();
  if (tool === 'eraser') {
    openMenu(anchor, [
      { label: 'Whole strokes', detail: 'Everything drawn in one go', checked: tools.eraser === 'stroke', run: () => setTools({ eraser: 'stroke' }) },
      { label: 'Only what it touches', detail: 'Leaves the rest of the stroke', checked: tools.eraser === 'part', run: () => setTools({ eraser: 'part' }) },
    ]);
  } else if (tool === 'text') {
    openMenu(
      anchor,
      TEXT_SIZES.map((s) => ({ label: s.name, hint: String(s.size), checked: s.size === tools.text.size, run: () => setTools({ text: { ...useTools.getState().text, size: s.size } }) })),
    );
  } else {
    const name = tool === 'highlighter' ? 'highlighter' : 'pen';
    widthMenu(anchor, name, tools[name].width, (width) => setTools({ [name]: { ...useTools.getState()[name], width } }));
  }
}

/** Three dots of colour. Pressing the one in use shows all the others. */
function Dots({ editor }: { editor: Editor }) {
  const tool = useEditor(editor, (s) => s.tool);
  const name = paletteOf(tool);
  const palette = useTools((s) => s[name]);
  return (
    <View role="radiogroup" aria-label="Color" style={{ flexDirection: 'row' }}>
      {palette.colors.map((color, i) => (
        <Dot
          key={i}
          color={color}
          on={i === palette.at}
          onPress={(anchor) => {
            // With nothing to colour, picking one means wanting to draw with it.
            if (tool === 'select' || tool === 'eraser') editor.setTool('pen');
            if (i === palette.at && tool !== 'select' && tool !== 'eraser') openColors(anchor, name, color, (c) => swapColor(name, c));
            else pickColor(name, i);
          }}
        />
      ))}
    </View>
  );
}

function Dot({ color, on, onPress }: { color: string; on: boolean; onPress: (anchor: ViewInstance) => void }) {
  const node = useRef<ViewInstance>(null);
  return (
    <Press ref={node} role="radio" aria-checked={on} tip={on ? `${colorName(color)}. Press for more colors.` : colorName(color)} aria-label={colorName(color)} onPress={() => onPress(node.current!)} style={{ width: 33, height: 46, alignItems: 'center', justifyContent: 'center' }}>
      <Swatch color={color} size={on ? 20 : 22} on={on} />
    </Press>
  );
}

function SizeButton({ editor }: { editor: Editor }) {
  const tool = useEditor(editor, (s) => s.tool);
  useTools();
  const node = useRef<ViewInstance>(null);
  if (tool === 'sticky') return <View style={{ width: 74 }} />;
  return (
    <Press ref={node} tip={tool === 'eraser' ? 'What the eraser removes' : tool === 'text' ? 'Text size' : 'Thickness'} onPress={() => openSizes(tool, node.current!)} hover={{ backgroundColor: '#f1f6ed' }} style={{ height: 46, minWidth: 74, borderRadius: 11, paddingLeft: 10, paddingRight: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3 }}>
      <T size={16} selectable={false}>
        {sizeLabel(tool)}
      </T>
      <Icon name="down" size={18} />
    </Press>
  );
}

export const TOOLBAR_WIDTH = 694;

/** The bar that floats above the page. */
export function Toolbar({ editor, room }: { editor: Editor; room: number }) {
  const node = useRef<ViewInstance>(null);
  useKeepFocus(node);
  const width = Math.min(TOOLBAR_WIDTH, room);
  // The ten buttons give way first, then the dots move into a menu.
  const full = width >= 600;
  const size = full ? Math.max(38, Math.min(48, (width - 210) / 10)) : Math.max(34, Math.min(46, (width - 68) / 10));
  return (
    <View ref={node} role="toolbar" aria-label="Tools" style={{ width, height: 60, borderRadius: 14, backgroundColor: colors.white, boxShadow: '0 4px 18px rgba(16, 42, 32, 0.09), 0 0 0 1px rgba(16, 42, 32, 0.04)', overflow: 'hidden' }}>
      <ScrollView horizontal bounces={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingHorizontal: 7, justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row' }}>
          <Tools editor={editor} size={size} />
          <UndoRedo editor={editor} size={size} />
        </View>
        {full ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Dots editor={editor} />
            <SizeButton editor={editor} />
          </View>
        ) : (
          <InkButton editor={editor} />
        )}
      </ScrollView>
    </View>
  );
}

/** Colour and thickness behind one button, where there is no room for more. */
function InkButton({ editor, up }: { editor: Editor; up?: boolean }) {
  const tool = useEditor(editor, (s) => s.tool);
  const name = paletteOf(tool);
  const palette = useTools((s) => s[name]);
  const node = useRef<ViewInstance>(null);
  return (
    <Press
      ref={node}
      tip="Color and thickness"
      onPress={() =>
        openPopover(
          node.current!,
          () => (
            <View style={{ padding: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Dots editor={editor} />
              <SizeButton editor={editor} />
            </View>
          ),
          { name: 'Color and thickness', align: 'end' },
        )
      }
      style={{ width: 44, height: 46, alignItems: 'center', justifyContent: 'center', marginLeft: up ? 0 : 6 }}>
      <Swatch color={palette.colors[palette.at] ?? colors.ink} size={22} on />
    </Press>
  );
}

/** The bar at the bottom of a phone. */
export function BottomBar({ editor, width, inset }: { editor: Editor; width: number; inset: number }) {
  const node = useRef<ViewInstance>(null);
  useKeepFocus(node);
  useFoot(59);
  const size = Math.max(32, Math.min(56, (width - 12 - 44) / 8));
  return (
    <View ref={node} role="toolbar" aria-label="Tools" style={{ backgroundColor: colors.white, borderTopWidth: 1, borderColor: '#dfe6dd', paddingBottom: inset }}>
      <ScrollView horizontal bounces={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, height: 58 }}>
        <Tools editor={editor} size={size} />
        <InkButton editor={editor} up />
      </ScrollView>
    </View>
  );
}
