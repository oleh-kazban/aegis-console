import type { UiMessages } from './messages.types';

export const defaultMessages: UiMessages = {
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
    removeNamed: ({ name }) => `Remove ${name}`,
    upload: 'Upload file',
  },
  notificationMenu: {
    title: 'Notifications',
    empty: 'No notifications',
    emptyDescription: "You're all caught up with server activity",
    dismissItem: ({ title }) => `Dismiss notification: ${title}`,
  },
  pagination: {
    label: 'Pagination Navigation',
    goToFirst: 'Go to first page',
    goToPrevious: 'Go to previous page',
    goToNext: 'Go to next page',
    goToLast: 'Go to last page',
    page: ({ page }) => `Page ${page}`,
    rowsPerPage: 'Rows per page:',
    showing: ({ from, to, total }) =>
      total === 0
        ? 'Showing 0 items'
        : `Showing ${from.toLocaleString()} to ${to.toLocaleString()} of ${total.toLocaleString()} items`,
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
    reorderColumn: ({ label }) => `Reorder ${label} column`,
    columnsHidden: ({ count }) => `${count} ${count === 1 ? 'column' : 'columns'} hidden`,
    toggleColumns: 'Toggle column visibility',
    searchColumns: 'Search columns',
    clearColumnSearch: 'Clear column search',
    loading: 'Loading',
    columnMoved: ({ name, position, total }) => `Moved ${name} to position ${position} of ${total}`,
  },
  kpiCard: { loading: 'Loading' },
  tag: { remove: 'Remove tag', removeNamed: ({ name }) => `Remove ${name}` },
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
    phrases: {},
  },
  logViewer: { followingPaused: 'Following paused' },
};
