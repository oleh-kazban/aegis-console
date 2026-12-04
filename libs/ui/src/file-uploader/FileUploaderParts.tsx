import type { DragEvent, MouseEvent, Ref } from 'react';

import { FileText, UploadCloud, X } from 'lucide-react';

import { Button } from '../button/Button';
import { useUiMessages } from '../messages';

import {
  formatFileSize,
  getDropZoneBorderClasses,
  getFileCardBorderClasses,
} from './FileUploader.utils';

export interface DragHandlers {
  onDragEnter: (e: DragEvent<HTMLElement>) => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
}

interface SelectedFileCardProps extends DragHandlers {
  file: File;
  disabled: boolean;
  displayError: boolean;
  isDragging: boolean;
  className: string;
  cardRef: Ref<HTMLDivElement>;
  onClear: (e?: MouseEvent) => void;
}

export function SelectedFileCard({
  file,
  disabled,
  displayError,
  isDragging,
  className,
  cardRef,
  onClear,
  ...dragHandlers
}: SelectedFileCardProps) {
  const messages = useUiMessages();
  const borderClasses = getFileCardBorderClasses(isDragging, displayError, disabled);

  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      {...dragHandlers}
      className={`flex items-center justify-between p-3 rounded-lg border shadow-xs transition-colors outline-none focus-visible:focus-ring ${borderClasses} ${className}`.trim()}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--color-surface-subtle)] text-[var(--color-primary)] shrink-0">
          <FileText className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="flex flex-col min-w-0 text-left">
          <span className="text-xs font-medium text-[var(--color-text-main)] truncate">
            {file.name}
          </span>
          <span className="text-caption text-[var(--color-text-muted)]">
            {formatFileSize(file.size)}
          </span>
        </div>
      </div>

      <Button
        variant="ghost"
        icon={X}
        aria-label={messages.fileUploader.removeNamed({ name: file.name })}
        disabled={disabled}
        onClick={onClear}
        className="shrink-0"
      />
    </div>
  );
}

interface DropZonePromptProps extends DragHandlers {
  disabled: boolean;
  displayError: boolean;
  isDragging: boolean;
  className: string;
  promptId: string;
  constraintsId: string;
  constraintsHint: string | null;
  describedBy?: string;
  ariaLabel?: string;
  label?: string;
  zoneRef: Ref<HTMLButtonElement>;
  onClick: () => void;
}

export function DropZonePrompt({
  disabled,
  displayError,
  isDragging,
  className,
  promptId,
  constraintsId,
  constraintsHint,
  describedBy,
  ariaLabel,
  label,
  zoneRef,
  onClick,
  ...dragHandlers
}: DropZonePromptProps) {
  const messages = useUiMessages();
  const borderClasses = getDropZoneBorderClasses(isDragging, displayError, disabled);

  return (
    <button
      ref={zoneRef}
      type="button"
      disabled={disabled}
      onClick={onClick}
      {...dragHandlers}
      aria-describedby={describedBy}
      aria-label={ariaLabel ?? label ?? messages.fileUploader.upload}
      className={`flex w-full flex-col items-center justify-center p-6 rounded-lg border-2 border-dashed transition-colors select-none text-center outline-none ${borderClasses} ${className}`.trim()}
    >
      <span className="flex items-center justify-center w-10 h-10 rounded-full bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] mb-3">
        <UploadCloud className="w-5 h-5" aria-hidden="true" />
      </span>
      <span id={promptId} className="text-xs font-medium text-[var(--color-text-main)]">
        {messages.fileUploader.prompt}
      </span>
      {constraintsHint && (
        <span id={constraintsId} className="text-caption text-[var(--color-text-muted)] mt-1">
          {constraintsHint}
        </span>
      )}
    </button>
  );
}
