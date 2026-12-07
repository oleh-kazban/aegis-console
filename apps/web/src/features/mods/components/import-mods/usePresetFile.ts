import { useRef, useState } from 'react';

import { i18n } from '@aegis/web/core/i18n';

/** Reads the chosen file; a slower read of an earlier file never overwrites a later one. */
export function usePresetFile(onInputChange: () => void) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const latestReadRef = useRef(0);

  const handleFileChange = async (file: File | null) => {
    const readId = ++latestReadRef.current;
    onInputChange();
    setSelectedFile(file);
    setFileContent('');
    setFileReadError(null);
    if (!file) return;

    try {
      const text = await file.text();
      if (readId === latestReadRef.current) setFileContent(text);
    } catch {
      if (readId === latestReadRef.current) setFileReadError(i18n.t('mods.import.fileReadError'));
    }
  };

  return { selectedFile, fileContent, fileReadError, handleFileChange };
}
