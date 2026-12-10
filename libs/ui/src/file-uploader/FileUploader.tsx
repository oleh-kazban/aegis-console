import {
  type ChangeEvent,
  type DragEvent,
  type InvalidEvent,
  type MouseEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { FormField } from '../form-field/FormField';
import { useUiMessages } from '../messages';

import type { FileUploaderProps } from './FileUploader.types';
import {
  formatFileSize,
  getConstraintsHint,
  validateFileSize,
  validateFileType,
} from './FileUploader.utils';
import { DropZonePrompt, SelectedFileCard } from './FileUploaderParts';

export function FileUploader({
  id: externalId,
  value,
  defaultValue,
  onChange,
  accept,
  maxSizeBytes,
  disabled = false,
  error,
  onError,
  label,
  helperText,
  className = '',
  containerClassName = '',
  ariaLabel,
  'aria-describedby': externalDescribedBy,
  name,
  required = false,
  selectedAnnouncement,
  removedAnnouncement,
}: FileUploaderProps) {
  const { fileUploader: text } = useUiMessages();
  const generatedId = useId();
  const inputId = externalId ?? generatedId;
  const isControlled = value !== undefined;
  const [internalFile, setInternalFile] = useState<File | null>(defaultValue ?? null);
  const currentFile = isControlled ? value : internalFile;

  const [internalError, setInternalError] = useState<string | null>(null);
  const displayError = error ?? internalError;

  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const zoneRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  // Set only by user actions, so controlled value changes never move focus.
  const pendingFocus = useRef<'card' | 'zone' | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [extraFileMessage, setExtraFileMessage] = useState<string | null>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const element = target === 'card' ? cardRef.current : zoneRef.current;
    if (element) {
      pendingFocus.current = null;
      element.focus();
    }
  }, [currentFile]);

  const promptId = `${inputId}-prompt`;
  const constraintsId = `${inputId}-constraints`;
  const constraintsHint = getConstraintsHint(accept, maxSizeBytes, text.upTo);

  const handleFile = (file: File): boolean => {
    if (disabled) return false;
    if (maxSizeBytes !== undefined && !validateFileSize(file, maxSizeBytes)) {
      const message = text.tooLarge({ size: formatFileSize(maxSizeBytes) });
      if (inputRef.current) {
        inputRef.current.value = '';
      }
      setInternalError(message);
      onError?.({
        type: 'FILE_TOO_LARGE',
        message,
        file,
      });
      return false;
    }
    if (!validateFileType(file, accept)) {
      const message = text.invalidType;
      if (inputRef.current) {
        inputRef.current.value = '';
      }
      setInternalError(message);
      onError?.({
        type: 'INVALID_TYPE',
        message,
        file,
      });
      return false;
    }

    setInternalError(null);
    if (!isControlled) {
      setInternalFile(file);
    }
    setAnnouncement(
      selectedAnnouncement ? selectedAnnouncement(file.name) : text.selected({ name: file.name }),
    );
    pendingFocus.current = 'card';
    onChange?.(file);
    return true;
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const accepted = handleFile(files[0]);
    setExtraFileMessage(
      accepted && files.length > 1 ? text.onlyOne({ name: files[0].name }) : null,
    );
  };

  const handleDragEnter = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragCounter.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) {
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDragging(false);
    if (disabled) return;

    handleFiles(e.dataTransfer.files);
  };

  const handleDropZoneClick = () => {
    if (disabled) return;
    inputRef.current?.click();
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    handleFiles(e.target.files);
    // Clear native input value so selecting the same file triggers change reliably
    e.target.value = '';
  };

  const handleClear = (e?: MouseEvent) => {
    e?.stopPropagation();
    if (disabled) return;
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    setInternalError(null);
    setExtraFileMessage(null);
    if (currentFile) {
      setAnnouncement(
        removedAnnouncement
          ? removedAnnouncement(currentFile.name)
          : text.removed({ name: currentFile.name }),
      );
    }
    pendingFocus.current = 'zone';
    if (!isControlled) {
      setInternalFile(null);
    }
    onChange?.(null);
  };

  const handleRequiredInvalid = (e: InvalidEvent<HTMLInputElement>) => {
    e.preventDefault();
    zoneRef.current?.focus();
  };

  const helperId = `${inputId}-helper`;
  const describedBy =
    [
      externalDescribedBy,
      promptId,
      constraintsHint ? constraintsId : null,
      helperText && !displayError ? helperId : null,
      displayError ? `${inputId}-error` : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <FormField
      id={inputId}
      label={label}
      labelFor={currentFile ? null : inputId}
      error={displayError ?? undefined}
      disabled={disabled}
      containerClassName={containerClassName}
    >
      <input
        ref={inputRef}
        type="file"
        id={inputId}
        name={name}
        required={required && !currentFile}
        accept={Array.isArray(accept) ? accept.join(',') : accept}
        disabled={disabled}
        onChange={handleInputChange}
        onInvalid={handleRequiredInvalid}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />

      {currentFile ? (
        <SelectedFileCard
          file={currentFile}
          disabled={disabled}
          displayError={Boolean(displayError)}
          isDragging={isDragging}
          className={className}
          cardRef={cardRef}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClear={handleClear}
        />
      ) : (
        <DropZonePrompt
          disabled={disabled}
          displayError={Boolean(displayError)}
          isDragging={isDragging}
          className={className}
          constraintsHint={constraintsHint}
          promptId={promptId}
          constraintsId={constraintsId}
          describedBy={describedBy}
          zoneRef={zoneRef}
          ariaLabel={ariaLabel}
          label={label}
          onClick={handleDropZoneClick}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        />
      )}

      {helperText && !displayError && (
        <p
          id={helperId}
          className="text-form-hint font-sans text-[var(--color-text-secondary)] leading-tight"
        >
          {helperText}
        </p>
      )}
      {extraFileMessage && (
        <p role="alert" className="text-form-hint font-sans text-[var(--color-text-secondary)]">
          {extraFileMessage}
        </p>
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </FormField>
  );
}
