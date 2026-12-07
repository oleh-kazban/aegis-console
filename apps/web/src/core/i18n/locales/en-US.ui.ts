/**
 * Kit messages (`UiMessages` of `@aegis/ui`), in the same English as the kit defaults.
 * Function messages use i18next interpolation; counts use plural keys.
 */
export const enUSUiTranslations = {
  loader: { label: 'Loading...' },
  toast: { dismiss: 'Dismiss notification' },
  notice: { dismiss: 'Dismiss notice' },
  breadcrumbs: {
    label: 'Breadcrumbs',
    showMore: 'Show more breadcrumbs',
    showLess: 'Show fewer breadcrumbs',
  },
  modal: { close: 'Close dialog' },
  datePicker: { select: 'Select date', clear: 'Clear date' },
  autosuggest: {
    clear: 'Clear search',
    suggestions: 'Search suggestions',
    searching: 'Searching...',
  },
  fileUploader: {
    prompt: 'Click to upload or drag and drop',
    removeNamed: 'Remove {{name}}',
    upload: 'Upload file',
  },
  notificationMenu: {
    title: 'Notifications',
    empty: 'No notifications',
    emptyDescription: "You're all caught up with server activity",
    dismissItem: 'Dismiss notification: {{title}}',
  },
  pagination: {
    label: 'Pagination Navigation',
    goToFirst: 'Go to first page',
    goToPrevious: 'Go to previous page',
    goToNext: 'Go to next page',
    goToLast: 'Go to last page',
    page: 'Page {{page}}',
    rowsPerPage: 'Rows per page:',
    showing_zero: 'Showing 0 items',
    showing_one: 'Showing {{from, number}} to {{to, number}} of {{count, number}} items',
    showing_other: 'Showing {{from, number}} to {{to, number}} of {{count, number}} items',
  },
  select: {
    options: 'Options',
    noOptions: 'No options available',
    clearSelection: 'Clear selection',
  },
  table: {
    noRecords: 'No records found',
    scrollable: 'Scrollable table',
    bulkActions: 'Table bulk actions',
    lockedColumn: 'Locked column',
    reorderColumn: 'Reorder {{label}} column',
    columnsHidden_one: '{{count}} columns hidden',
    columnsHidden_other: '{{count}} columns hidden',
    toggleColumns: 'Toggle column visibility',
    searchColumns: 'Search columns',
    clearColumnSearch: 'Clear column search',
    loading: 'Loading',
    columnMoved: 'Moved {{name}} to position {{position}} of {{total}}',
  },
  kpiCard: { loading: 'Loading' },
  tag: { remove: 'Remove tag', removeNamed: 'Remove {{name}}' },
  tagInput: { suggestions: 'Tag suggestions' },
  tagSelect: {
    options: 'Options',
    clearAll: 'Clear all selections',
    clearSearch: 'Clear search query',
    search: 'Search options',
  },
  codeEditor: {
    search: {
      find: 'Find',
      replace: 'Replace',
      next: 'Next match',
      previous: 'Previous match',
      all: 'Select all matches',
      matchCase: 'Match case',
      regexp: 'Regular expression',
      wholeWord: 'Whole word',
      replaceOne: 'Replace',
      replaceAll: 'Replace all',
      close: 'Close search',
    },
    // CodeMirror phrases keyed by the English phrase; English keeps the built-in text.
    phrases: {} as Record<string, string>,
  },
  logViewer: { followingPaused: 'Following paused' },
};

export type UiTranslations = typeof enUSUiTranslations;
