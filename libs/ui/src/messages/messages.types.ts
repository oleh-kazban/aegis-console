export interface UiMessages {
  loader: { label: string };
  toast: { dismiss: string };
  notice: { dismiss: string };
  breadcrumbs: { label: string; showMore: string; showLess: string };
  modal: { close: string };
  datePicker: { select: string; clear: string };
  autosuggest: { clear: string; suggestions: string; searching: string };
  fileUploader: {
    prompt: string;
    removeNamed: (params: { name: string }) => string;
    upload: string;
  };
  notificationMenu: {
    title: string;
    empty: string;
    emptyDescription: string;
    dismissItem: (params: { title: string }) => string;
  };
  pagination: {
    label: string;
    goToFirst: string;
    goToPrevious: string;
    goToNext: string;
    goToLast: string;
    page: (params: { page: number }) => string;
    rowsPerPage: string;
    showing: (params: { from: number; to: number; total: number }) => string;
  };
  select: { options: string; noOptions: string; clearSelection: string };
  table: {
    noRecords: string;
    scrollable: string;
    bulkActions: string;
    lockedColumn: string;
    reorderColumn: (params: { label: string }) => string;
    columnsHidden: (params: { count: number }) => string;
    toggleColumns: string;
    searchColumns: string;
    clearColumnSearch: string;
    loading: string;
    columnMoved: (params: { name: string; position: number; total: number }) => string;
  };
  kpiCard: { loading: string };
  tag: { remove: string; removeNamed: (params: { name: string }) => string };
  tagInput: { suggestions: string };
  tagSelect: { options: string; clearAll: string; clearSearch: string; search: string };
  codeEditor: {
    search: {
      find: string;
      replace: string;
      next: string;
      previous: string;
      all: string;
      matchCase: string;
      regexp: string;
      wholeWord: string;
      replaceOne: string;
      replaceAll: string;
      close: string;
    };
    /** CodeMirror built-in phrases, keyed by the English phrase. */
    phrases: Record<string, string>;
  };
  logViewer: { followingPaused: string };
}

type AnyMessageFn = (...args: never[]) => unknown;

export type DeepPartial<T> = T extends AnyMessageFn
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type UiMessagesOverride = DeepPartial<UiMessages>;
