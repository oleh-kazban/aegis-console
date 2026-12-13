export interface UiMessages {
  loader: { label: string };
  toast: { dismiss: string };
  notice: { dismiss: string };
  breadcrumbs: { label: string; showMore: string; showLess: string };
  modal: { close: string };
  confirmation: {
    cancel: string;
    confirm: string;
    keywordLabel: string;
    keywordHint: (params: { keyword: string }) => string;
    countdown: (params: { label: string; seconds: number }) => string;
  };
  datePicker: { select: string; clear: string; required: string; outOfRange: string };
  timePicker: {
    select: string;
    clear: string;
    required: string;
    outOfRange: string;
    hours: string;
    minutes: string;
    done: string;
  };
  autosuggest: {
    clear: string;
    suggestions: string;
    searching: string;
    placeholder: string;
    noResults: string;
  };
  passwordInput: { show: string; hide: string };
  floatingMenu: { placeholder: string };
  fileUploader: {
    prompt: string;
    removeNamed: (params: { name: string }) => string;
    upload: string;
    tooLarge: (params: { size: string }) => string;
    invalidType: string;
    onlyOne: (params: { name: string }) => string;
    upTo: (params: { size: string }) => string;
    selected: (params: { name: string }) => string;
    removed: (params: { name: string }) => string;
  };
  notificationMenu: {
    title: string;
    empty: string;
    emptyDescription: string;
    dismissItem: (params: { title: string }) => string;
    newCount: (params: { count: number }) => string;
    markAllRead: string;
    /** Accessible name of the bell button with unread items. */
    trigger: (params: { count: number }) => string;
    triggerNoUnread: string;
    viewAll: string;
  };
  pagination: {
    label: string;
    goToFirst: string;
    goToPrevious: string;
    goToNext: string;
    goToLast: string;
    page: (params: { page: number }) => string;
    pageOf: (params: { page: number; total: number }) => string;
    rowsPerPage: string;
    showing: (params: { from: number; to: number; total: number }) => string;
  };
  select: { options: string; noOptions: string; clearSelection: string; placeholder: string };
  table: {
    noRecords: string;
    scrollable: string;
    bulkActions: string;
    lockedColumn: string;
    reorderColumn: (params: { label: string }) => string;
    reorderHint: (params: { label: string }) => string;
    columnsHidden: (params: { count: number }) => string;
    toggleColumns: string;
    searchColumns: string;
    clearColumnSearch: string;
    loading: string;
    columnMoved: (params: { name: string; position: number; total: number }) => string;
    columns: string;
    columnsTitle: string;
    columnsSubtitle: string;
    columnsSearchPlaceholder: string;
    columnsVisible: (params: { visible: number; total: number }) => string;
    noColumns: string;
    showAll: string;
    resetColumns: string;
    selected: (params: { count: number }) => string;
    clearSelection: string;
  };
  kpiCard: { loading: string };
  tag: { remove: string; removeNamed: (params: { name: string }) => string };
  tagInput: {
    suggestions: string;
    placeholder: string;
    duplicate: string;
    maxTags: (params: { count: number }) => string;
    invalid: string;
  };
  tagSelect: {
    options: string;
    clearAll: string;
    clearSearch: string;
    search: string;
    placeholder: string;
    searchPlaceholder: string;
    noOptions: string;
  };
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
  logViewer: {
    followingPaused: string;
    empty: string;
    jumpToLatest: string;
    newLines: (params: { count: number }) => string;
  };
}

type AnyMessageFn = (...args: never[]) => unknown;

export type DeepPartial<T> = T extends AnyMessageFn
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type UiMessagesOverride = DeepPartial<UiMessages>;
