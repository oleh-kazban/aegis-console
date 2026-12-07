import { useEffect, useEffectEvent, useId, useImperativeHandle, useRef, useState } from 'react';

import { setDiagnostics } from '@codemirror/lint';
import { EditorState, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { FormField, getFieldDescribedBy } from '../form-field/FormField';
import { useUiMessages } from '../messages';

import {
  ariaLabelExtension,
  createCompartments,
  editorSetup,
  externalSyncAnnotations,
  fieldAttributesExtension,
  isExternalSync,
  languageExtension,
  phrasesExtension,
  readOnlyExtension,
  readOnlyRangesExtension,
  searchExtension,
  setReadOnlyRanges,
} from './CodeEditor.extensions';
import type {
  CodeEditorDiagnostic,
  CodeEditorProps,
  CodeEditorReadOnlyRange,
} from './CodeEditor.types';
import { clampLine, computeTextChange, toLintDiagnostics } from './CodeEditor.utils';

export type { CodeEditorProps };

const NO_DIAGNOSTICS: readonly CodeEditorDiagnostic[] = [];
const NO_RANGES: readonly CodeEditorReadOnlyRange[] = [];

export function CodeEditor({
  ref,
  value,
  onChange,
  language = 'plain',
  diagnostics = NO_DIAGNOSTICS,
  readOnly: readOnlyProp = false,
  readOnlyRanges = NO_RANGES,
  containerClassName = '',
  ariaLabel,
  id: externalId,
  label,
  name,
  required = false,
  error,
  onBlur,
  disabled = false,
}: CodeEditorProps) {
  const readOnly = readOnlyProp || disabled;
  const generatedId = useId();
  const id = externalId ?? generatedId;
  const { search: searchLabels, phrases } = useUiMessages().codeEditor;
  const searchLabelsRef = useRef(searchLabels);
  const fieldAttributes = {
    id,
    disabled,
    labelId: label ? `${id}-label` : undefined,
    required,
    invalid: Boolean(error),
    describedBy: getFieldDescribedBy({ id, error }),
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [compartments] = useState(createCompartments);

  const emitChange = useEffectEvent((next: string) => {
    onChange?.(next);
  });

  const createView = useEffectEvent(
    (parent: HTMLElement) =>
      new EditorView({
        parent,
        state: EditorState.create({
          doc: value,
          extensions: [
            editorSetup(),
            compartments.language.of(languageExtension(language)),
            compartments.readOnly.of(readOnlyExtension(readOnly)),
            compartments.ariaLabel.of(ariaLabelExtension(ariaLabel)),
            compartments.field.of(fieldAttributesExtension(fieldAttributes)),
            compartments.search.of(searchExtension(searchLabelsRef)),
            compartments.phrases.of(phrasesExtension(phrases)),
            readOnlyRangesExtension(readOnlyRanges),
            EditorView.updateListener.of(update => {
              if (update.docChanged && !update.transactions.some(isExternalSync)) {
                emitChange(update.state.doc.toString());
              }
            }),
          ],
        }),
      }),
  );

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    const view = createView(parent);
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const change = computeTextChange(view.state.doc.toString(), value);
    if (!change) return;
    view.dispatch({
      changes: change,
      annotations: [...externalSyncAnnotations(), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.language.reconfigure(languageExtension(language)),
    });
  }, [compartments, language]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.readOnly.reconfigure(readOnlyExtension(readOnly)),
    });
  }, [compartments, readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.ariaLabel.reconfigure(ariaLabelExtension(ariaLabel)),
    });
  }, [compartments, ariaLabel]);

  const { labelId, describedBy, invalid } = fieldAttributes;
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.field.reconfigure(
        fieldAttributesExtension({ id, labelId, required, invalid, describedBy, disabled }),
      ),
    });
  }, [compartments, id, labelId, required, invalid, describedBy, disabled]);

  useEffect(() => {
    searchLabelsRef.current = searchLabels;
    viewRef.current?.dispatch({
      effects: compartments.search.reconfigure(searchExtension(searchLabelsRef)),
    });
  }, [compartments, searchLabels]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.phrases.reconfigure(phrasesExtension(phrases)),
    });
  }, [compartments, phrases]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setReadOnlyRanges(readOnlyRanges) });
  }, [readOnlyRanges]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(setDiagnostics(view.state, toLintDiagnostics(view.state.doc, diagnostics)));
  }, [diagnostics]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        viewRef.current?.focus();
      },
      revealLine: (line: number) => {
        const view = viewRef.current;
        if (!view) return;
        const position = view.state.doc.line(clampLine(view.state.doc, line)).from;
        view.dispatch({
          selection: { anchor: position },
          effects: EditorView.scrollIntoView(position, { y: 'center' }),
        });
        view.focus();
      },
    }),
    [],
  );

  let borderClasses = 'border-[var(--color-border)] focus-within:border-[var(--color-primary)]';
  if (error) {
    borderClasses =
      'border-[var(--color-status-danger)] focus-within:border-[var(--color-status-danger)]';
  } else if (readOnly) {
    borderClasses = 'border-[var(--color-border)]';
  }
  const surfaceClasses = readOnly
    ? 'bg-[var(--color-surface-subtle)]/50'
    : 'bg-[var(--color-surface)] focus-within:focus-ring';

  return (
    <FormField
      id={id}
      labelId={label ? `${id}-label` : undefined}
      labelFor={null}
      onLabelClick={() => viewRef.current?.focus()}
      label={label}
      error={error}
      required={required}
      disabled={disabled}
    >
      {name && <input type="hidden" name={name} value={value} />}
      <div
        ref={containerRef}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
        }}
        className={`overflow-hidden rounded-lg border ${borderClasses} ${surfaceClasses} shadow-xs transition-colors ${disabled ? 'opacity-50' : ''} ${containerClassName}`.trim()}
      />
    </FormField>
  );
}
