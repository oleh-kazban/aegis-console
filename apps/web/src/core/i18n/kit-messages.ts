import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { TFunction } from 'i18next';

import type { UiMessages } from '@aegis/ui';

/** The dictionary holds strings only; a missing object comes back as the key string. */
function readPhrases(value: unknown): Record<string, string> {
  return typeof value === 'object' && value !== null ? (value as Record<string, string>) : {};
}

/** R-LNG-6: the kit messages from the dictionary (`ui.*`), for `UiMessagesProvider`. */
export function buildKitMessages(t: TFunction): UiMessages {
  return {
    loader: { label: t('ui.loader.label') },
    toast: { dismiss: t('ui.toast.dismiss') },
    notice: { dismiss: t('ui.notice.dismiss') },
    breadcrumbs: {
      label: t('ui.breadcrumbs.label'),
      showMore: t('ui.breadcrumbs.showMore'),
      showLess: t('ui.breadcrumbs.showLess'),
    },
    modal: { close: t('ui.modal.close') },
    confirmation: {
      cancel: t('ui.confirmation.cancel'),
      confirm: t('ui.confirmation.confirm'),
      keywordLabel: t('ui.confirmation.keywordLabel'),
      keywordHint: ({ keyword }) => t('ui.confirmation.keywordHint', { keyword }),
      countdown: ({ label, seconds }) => t('ui.confirmation.countdown', { label, seconds }),
    },
    datePicker: {
      select: t('ui.datePicker.select'),
      clear: t('ui.datePicker.clear'),
      required: t('ui.datePicker.required'),
      outOfRange: t('ui.datePicker.outOfRange'),
    },
    timePicker: {
      select: t('ui.timePicker.select'),
      clear: t('ui.timePicker.clear'),
      required: t('ui.timePicker.required'),
      outOfRange: t('ui.timePicker.outOfRange'),
      hours: t('ui.timePicker.hours'),
      minutes: t('ui.timePicker.minutes'),
      done: t('ui.timePicker.done'),
    },
    autosuggest: {
      clear: t('ui.autosuggest.clear'),
      suggestions: t('ui.autosuggest.suggestions'),
      searching: t('ui.autosuggest.searching'),
      placeholder: t('ui.autosuggest.placeholder'),
      noResults: t('ui.autosuggest.noResults'),
    },
    passwordInput: { show: t('ui.passwordInput.show'), hide: t('ui.passwordInput.hide') },
    floatingMenu: { placeholder: t('ui.floatingMenu.placeholder') },
    fileUploader: {
      prompt: t('ui.fileUploader.prompt'),
      removeNamed: ({ name }) => t('ui.fileUploader.removeNamed', { name }),
      upload: t('ui.fileUploader.upload'),
      tooLarge: ({ size }) => t('ui.fileUploader.tooLarge', { size }),
      invalidType: t('ui.fileUploader.invalidType'),
      onlyOne: ({ name }) => t('ui.fileUploader.onlyOne', { name }),
      upTo: ({ size }) => t('ui.fileUploader.upTo', { size }),
      selected: ({ name }) => t('ui.fileUploader.selected', { name }),
      removed: ({ name }) => t('ui.fileUploader.removed', { name }),
    },
    notificationMenu: {
      title: t('ui.notificationMenu.title'),
      empty: t('ui.notificationMenu.empty'),
      emptyDescription: t('ui.notificationMenu.emptyDescription'),
      dismissItem: ({ title }) => t('ui.notificationMenu.dismissItem', { title }),
      newCount: ({ count }) => t('ui.notificationMenu.newCount', { count }),
      markAllRead: t('ui.notificationMenu.markAllRead'),
      trigger: ({ count }) => t('ui.notificationMenu.trigger', { count }),
      triggerNoUnread: t('ui.notificationMenu.triggerNoUnread'),
      viewAll: t('ui.notificationMenu.viewAll'),
    },
    pagination: {
      label: t('ui.pagination.label'),
      goToFirst: t('ui.pagination.goToFirst'),
      goToPrevious: t('ui.pagination.goToPrevious'),
      goToNext: t('ui.pagination.goToNext'),
      goToLast: t('ui.pagination.goToLast'),
      page: ({ page }) => t('ui.pagination.page', { page }),
      pageOf: ({ page, total }) => t('ui.pagination.pageOf', { page, total }),
      rowsPerPage: t('ui.pagination.rowsPerPage'),
      showing: ({ from, to, total }) => t('ui.pagination.showing', { from, to, count: total }),
    },
    select: {
      options: t('ui.select.options'),
      noOptions: t('ui.select.noOptions'),
      clearSelection: t('ui.select.clearSelection'),
      placeholder: t('ui.select.placeholder'),
    },
    table: {
      noRecords: t('ui.table.noRecords'),
      scrollable: t('ui.table.scrollable'),
      bulkActions: t('ui.table.bulkActions'),
      lockedColumn: t('ui.table.lockedColumn'),
      reorderColumn: ({ label }) => t('ui.table.reorderColumn', { label }),
      reorderHint: ({ label }) => t('ui.table.reorderHint', { label }),
      columnsHidden: ({ count }) => t('ui.table.columnsHidden', { count }),
      toggleColumns: t('ui.table.toggleColumns'),
      searchColumns: t('ui.table.searchColumns'),
      clearColumnSearch: t('ui.table.clearColumnSearch'),
      loading: t('ui.table.loading'),
      columnMoved: ({ name, position, total }) =>
        t('ui.table.columnMoved', { name, position, total }),
      columns: t('ui.table.columns'),
      columnsTitle: t('ui.table.columnsTitle'),
      columnsSubtitle: t('ui.table.columnsSubtitle'),
      columnsSearchPlaceholder: t('ui.table.columnsSearchPlaceholder'),
      columnsVisible: ({ visible, total }) => t('ui.table.columnsVisible', { visible, total }),
      noColumns: t('ui.table.noColumns'),
      showAll: t('ui.table.showAll'),
      resetColumns: t('ui.table.resetColumns'),
      selected: ({ count }) => t('ui.table.selected', { count }),
      clearSelection: t('ui.table.clearSelection'),
    },
    kpiCard: { loading: t('ui.kpiCard.loading') },
    tag: {
      remove: t('ui.tag.remove'),
      removeNamed: ({ name }) => t('ui.tag.removeNamed', { name }),
    },
    tagInput: {
      suggestions: t('ui.tagInput.suggestions'),
      placeholder: t('ui.tagInput.placeholder'),
      duplicate: t('ui.tagInput.duplicate'),
      maxTags: ({ count }) => t('ui.tagInput.maxTags', { count }),
      invalid: t('ui.tagInput.invalid'),
    },
    tagSelect: {
      options: t('ui.tagSelect.options'),
      clearAll: t('ui.tagSelect.clearAll'),
      clearSearch: t('ui.tagSelect.clearSearch'),
      search: t('ui.tagSelect.search'),
      placeholder: t('ui.tagSelect.placeholder'),
      searchPlaceholder: t('ui.tagSelect.searchPlaceholder'),
      noOptions: t('ui.tagSelect.noOptions'),
    },
    codeEditor: {
      search: {
        find: t('ui.codeEditor.search.find'),
        replace: t('ui.codeEditor.search.replace'),
        next: t('ui.codeEditor.search.next'),
        previous: t('ui.codeEditor.search.previous'),
        all: t('ui.codeEditor.search.all'),
        matchCase: t('ui.codeEditor.search.matchCase'),
        regexp: t('ui.codeEditor.search.regexp'),
        wholeWord: t('ui.codeEditor.search.wholeWord'),
        replaceOne: t('ui.codeEditor.search.replaceOne'),
        replaceAll: t('ui.codeEditor.search.replaceAll'),
        close: t('ui.codeEditor.search.close'),
      },
      phrases: readPhrases(t('ui.codeEditor.phrases', { returnObjects: true })),
    },
    logViewer: {
      followingPaused: t('ui.logViewer.followingPaused'),
      empty: t('ui.logViewer.empty'),
      jumpToLatest: t('ui.logViewer.jumpToLatest'),
      newLines: ({ count }) => t('ui.logViewer.newLines', { count }),
    },
  };
}

/** Kit messages for the language in use; a new object only when the language changes. */
export function useKitMessages(): UiMessages {
  // react-i18next gives a new t when the language changes.
  const { t } = useTranslation();
  return useMemo(() => buildKitMessages(t), [t]);
}
