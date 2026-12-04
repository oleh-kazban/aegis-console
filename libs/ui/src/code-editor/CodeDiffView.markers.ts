import { getChunks } from '@codemirror/merge';
import type { Extension } from '@codemirror/state';
import { gutter, GutterMarker } from '@codemirror/view';

class SignMarker extends GutterMarker {
  constructor(private readonly sign: '+' | '-') {
    super();
  }

  toDOM() {
    return document.createTextNode(this.sign);
  }
}

const ADDED = new SignMarker('+');
const REMOVED = new SignMarker('-');

/**
 * A `+` / `-` gutter next to the changed lines, so added and removed lines do not rely on colour.
 * Side `a` of a side-by-side view shows removed lines; side `b` and the unified view show added
 * lines, and the unified view marks each deleted chunk widget with `-`.
 */
export function changeSignGutter(): Extension {
  return gutter({
    class: 'cm-diffSigns',
    lineMarker(view, line) {
      const info = getChunks(view.state);
      if (!info) return null;
      const removedSide = info.side === 'a';
      for (const chunk of info.chunks) {
        const from = removedSide ? chunk.fromA : chunk.fromB;
        const end = removedSide ? chunk.endA : chunk.endB;
        if (line.from >= from && line.from < end) return removedSide ? REMOVED : ADDED;
      }
      return null;
    },
    lineMarkerChange: update =>
      getChunks(update.startState)?.chunks !== getChunks(update.state)?.chunks,
    // The unified view's deleted-chunk widget is the only block widget that carries its own builder.
    widgetMarker: (_view, widget) => ('buildDOM' in widget ? REMOVED : null),
  });
}
