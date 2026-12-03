import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FILE_READ_ERROR } from './import-preset.utils';
import { usePresetFile } from './usePresetFile';

function makeFile(text: () => Promise<string>): File {
  const file = new File(['x'], 'preset.json', { type: 'application/json' });
  file.text = text;
  return file;
}

describe('usePresetFile', () => {
  it('starts empty', () => {
    const { result } = renderHook(() => usePresetFile(vi.fn()));
    expect(result.current).toMatchObject({
      selectedFile: null,
      fileContent: '',
      fileReadError: null,
    });
  });

  it('calls onInputChange and exposes the file content', async () => {
    const onInputChange = vi.fn();
    const { result } = renderHook(() => usePresetFile(onInputChange));
    const file = makeFile(() => Promise.resolve('{"a":1}'));

    await act(() => result.current.handleFileChange(file));

    expect(onInputChange).toHaveBeenCalledTimes(1);
    expect(result.current.selectedFile).toBe(file);
    expect(result.current.fileContent).toBe('{"a":1}');
  });

  it('sets the read error when the file cannot be read', async () => {
    const { result } = renderHook(() => usePresetFile(vi.fn()));

    await act(() =>
      result.current.handleFileChange(makeFile(() => Promise.reject(new Error('x')))),
    );

    expect(result.current.fileReadError).toBe(FILE_READ_ERROR);
    expect(result.current.fileContent).toBe('');
  });

  it('clears the file, content and error when called with null', async () => {
    const onInputChange = vi.fn();
    const { result } = renderHook(() => usePresetFile(onInputChange));
    await act(() =>
      result.current.handleFileChange(makeFile(() => Promise.reject(new Error('x')))),
    );

    await act(() => result.current.handleFileChange(null));

    expect(onInputChange).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({
      selectedFile: null,
      fileContent: '',
      fileReadError: null,
    });
  });

  it('never lets a slower read of an earlier file overwrite a later one', async () => {
    const { result } = renderHook(() => usePresetFile(vi.fn()));
    let resolveSlow: (text: string) => void = _value => undefined;
    const slow = makeFile(() => new Promise<string>(resolve => (resolveSlow = resolve)));
    const fast = makeFile(() => Promise.resolve('fast'));

    let slowDone: Promise<void> = Promise.resolve();
    act(() => {
      slowDone = result.current.handleFileChange(slow);
    });
    await act(() => result.current.handleFileChange(fast));
    await act(async () => {
      resolveSlow('slow');
      await slowDone;
    });

    expect(result.current.selectedFile).toBe(fast);
    expect(result.current.fileContent).toBe('fast');
  });
});
