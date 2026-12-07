import { useCallback, useRef } from 'react';
import { useActions } from '../store/context';

/**
 * File import + dataset generation with busy feedback. Shared by the header
 * and the empty state so both entry points behave identically.
 */
export function useCommands() {
  const actions = useActions();
  const input = useRef<HTMLInputElement>(null);

  const importFile = useCallback(
    async (file: File) => {
      actions.setBusy(`Importing ${file.name}…`);
      try {
        const text = await file.text();
        actions.importText(text, file.name);
      } catch (error) {
        actions.toast(`Could not read ${file.name}: ${error instanceof Error ? error.message : 'unknown error'}`, 'error');
      } finally {
        actions.setBusy(null);
      }
    },
    [actions],
  );

  const generate = useCallback(
    (count: number) => {
      actions.setBusy(`Generating ${count.toLocaleString('en-US')} events…`);
      // Yield a frame so the busy indicator paints before the synchronous work.
      setTimeout(() => {
        try {
          actions.generate(count);
        } finally {
          actions.setBusy(null);
        }
      }, 16);
    },
    [actions],
  );

  const openImport = useCallback(() => input.current?.click(), []);

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept=".json,.ndjson,.jsonl,application/json"
      className="visually-hidden"
      tabIndex={-1}
      aria-label="Import event log file"
      data-testid="file-input"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void importFile(file);
      }}
    />
  );

  return { openImport, generate, fileInput };
}
