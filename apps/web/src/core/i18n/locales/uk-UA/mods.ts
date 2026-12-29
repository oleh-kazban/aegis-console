// Ukrainian strings for the mods area (R13 part C). Terms: docs-internal/product/translations.md section 5.
export const modsUkUA = {
  page: {
    title: 'Керування модами',
    subtitle:
      'Керуйте модами зі Steam Workshop і локальними модами, задавайте порядок завантаження та переглядайте параметри запуску для <server>{{serverName}}</server>.',
    loadErrorTitle: 'Не вдалося завантажити моди сервера',
    loadErrorDescription: 'Не вдалося отримати список модів вибраного сервера. Спробуйте ще раз.',
  },
  header: {
    checkUpdates: 'Перевірити оновлення',
    importPreset: 'Імпортувати пресет',
    exportPreset: 'Експортувати пресет',
    exportUnavailable: 'Немає модів зі Steam Workshop для експорту',
    addMod: 'Додати мод',
  },
  remove: {
    title: 'Прибрати мод із сервера',
    description:
      'Прибрати «{{name}}» із {{serverName}}? Порядок завантаження буде перераховано автоматично.',
    confirm: 'Прибрати мод',
    deleteCacheLabel:
      'Також видалити кешовані файли Workshop із диска (не використовуються іншими серверами)',
  },
  replace: {
    menuAction: 'Зробити копію й замінити...',
    title: 'Резервна копія й заміна справжніх тек',
    description:
      'Ці теки в каталозі сервера є справжніми теками, а не посиланнями на завантаження Workshop. Кожну буде перейменовано на резервну копію й замінено посиланням. Нічого не видаляється.',
    listLabel: 'Справжні теки для заміни',
    backupName:
      "Ім'я копії: {{pattern}} (локальний час сервера). Якщо ім'я зайняте, додається номер. Видаліть копії вручну, щоб звільнити місце.",
    confirm: 'Зробити копію й замінити',
    batchLimit:
      'Цей запуск обробить перші теки: {{count}}. Ще {{remaining}} залишаться в банері; запустіть повторно після завершення.',
    moreRemain: 'Залишилось справжніх тек: {{count}}.',
    successToast: 'Зроблено копію й замінено тек: {{count}}',
    downloadStarted: 'Розпочато завантаження модів: {{count}}.',
    partialTitle: 'Деякі теки не замінено',
    reasonGroup: 'Модів: {{count}}: {{reason}}',
    skipped: 'Пропущено: {{count}}',
    failedFallback: 'Не вдалося зробити копії й замінити теки',
  },
  banners: {
    realFoldersTitle: 'Справжні теки блокують посилання Workshop',
    realFoldersBody_one: 'У каталозі сервера {{count}} мод має справжню теку замість посилання.',
    realFoldersBody_few: 'У каталозі сервера {{count}} моди мають справжні теки замість посилань.',
    realFoldersBody_many:
      'У каталозі сервера {{count}} модів мають справжні теки замість посилань.',
    realFoldersBody_other:
      'У каталозі сервера {{count}} моду мають справжні теки замість посилань.',
    realFoldersLocked: 'Зупиніть сервер, щоб замінити теки.',
    realFoldersBusy: 'Виконується завдання SteamCMD.',
    lockedTitle: 'Сервер активний – налаштування модів заблоковано',
    lockedBody:
      'Цей сервер зараз має стан <status>{{status}}</status>. Поки процес активний, додавати, редагувати, вмикати, переставляти й видаляти моди не можна. Перевіряти оновлення в Steam Workshop можна й далі.',
    updatesTitle: 'Доступні оновлення зі Steam Workshop',
    updatesBody_one:
      'У Steam Workshop доступне {{count}} оновлення порівняно з часом останньої синхронізації.',
    updatesBody_few:
      'У Steam Workshop доступні {{count}} оновлення порівняно з часом останньої синхронізації.',
    updatesBody_many:
      'У Steam Workshop доступно {{count}} оновлень порівняно з часом останньої синхронізації.',
    updatesBody_other:
      'У Steam Workshop доступно {{count}} оновлення порівняно з часом останньої синхронізації.',
    reorderPausedFilteredAndSorted:
      'Перетягування й кнопки зміни порядку завантаження вимкнено, поки діє пошук, фільтр стану або власне сортування.',
    reorderPausedFiltered:
      'Перетягування й кнопки зміни порядку завантаження вимкнено, поки діє пошук або фільтр стану.',
    reorderPausedSorted:
      'Перетягування й кнопки зміни порядку завантаження вимкнено, поки діє власне сортування.',
    resetSort: 'Порядок завантаження',
  },
  toolbar: {
    filterLabel: 'Фільтрувати моди',
    searchPlaceholder: 'Пошук за назвою, @текою або Workshop ID…',
    statusFilterLabel: 'Фільтр за станом синхронізації',
    targetFilterLabel: 'Фільтр за ціллю завантаження',
    allStatuses: 'Усі стани',
    allTargets: 'Усі цілі',
  },
  columns: {
    order: 'Порядок',
    mod: 'Мод',
    folderName: 'Тека @',
    loadTarget: 'Ціль',
    sizeBytes: 'Розмір',
    syncStatus: 'Синхронізація',
    remoteUpdatedAt: 'Оновлено у Workshop',
    lastSyncedAt: 'Остання інсталяція',
    createdAt: 'Додано',
    enabled: 'Увімкнено',
    actions: 'Дії',
  },
  syncStatus: {
    upToDate: 'Актуальний',
    updateAvailable: 'Є оновлення',
    notSynced: 'Не синхронізовано',
    local: 'Локальний',
    lastChecked: 'Остання перевірка: {{value}}',
    neverChecked: 'ніколи',
  },
  targets: {
    clientServer: 'Клієнт і сервер',
    serverOnly: 'Лише сервер',
    serverOnlyTag: 'Лише сервер',
    clientOptional: 'Клієнт, необов’язковий',
    clientServerFlag: 'Клієнт і сервер (-mod=)',
    serverOnlyFlag: 'Лише сервер (-serverMod=)',
    clientOptionalLegacy: 'Клієнт, необов’язковий (застаріле)',
  },
  table: {
    label: 'Моди сервера',
    emptyFilteredTitle: 'Немає відповідних модів',
    emptyFilteredDescription: 'Очистьте пошуковий запит або фільтри стану.',
    emptyTitle: 'Моди не налаштовано',
    emptyDescription:
      'Додайте елементи чи колекції зі Steam Workshop або локальні моди, щоб скласти порядок завантаження сервера.',
    reorder: 'Перемістити {{name}}',
    enable: 'Увімкнути {{name}}',
    actions: 'Дії для {{name}}',
    workshopLink: 'Workshop №{{id}}',
    localMod: 'Мод із локальної теки',
    missingFolder: 'Немає @теки',
    markSynced: 'Позначити синхронізованим',
    moveUp: 'Перемістити вгору',
    moveDown: 'Перемістити вниз',
  },
  size: {
    unknown: 'Розмір невідомий',
    megabytes: '{{value}} МБ',
    gigabytes: '{{value}} ГБ',
  },
  itemMeta: 'ID: {{id}} • {{target}}',
  launch: {
    title: 'Перегляд параметрів запуску',
    subtitle:
      'Прапорці командного рядка DayZ з увімкнених модів за зростанням порядку завантаження, лише для читання',
    copied: 'Скопійовано',
    copyAll: 'Копіювати всі прапорці',
    copiedAll: 'Усі прапорці скопійовано',
    missingTitle: 'Моди без назви @теки',
    missing_one:
      '{{count}} увімкнений мод не має налаштованого <code>@folderName</code>. Під час запуску Aegis шукає його теку на диску за Workshop ID або назвою мода. Якщо теку не знайдено, сервер не запуститься. Відредагуйте мод і вкажіть його <code>@folderName</code>.',
    missing_few:
      '{{count}} увімкнені моди не мають налаштованого <code>@folderName</code>. Під час запуску Aegis шукає їхні теки на диску за Workshop ID або назвою мода. Якщо якусь теку не знайдено, сервер не запуститься. Відредагуйте кожен мод і вкажіть його <code>@folderName</code>.',
    missing_many:
      '{{count}} увімкнених модів не мають налаштованого <code>@folderName</code>. Під час запуску Aegis шукає їхні теки на диску за Workshop ID або назвою мода. Якщо якусь теку не знайдено, сервер не запуститься. Відредагуйте кожен мод і вкажіть його <code>@folderName</code>.',
    missing_other:
      'Увімкнених модів без налаштованого <code>@folderName</code>: {{count}}. Під час запуску Aegis шукає їхні теки на диску за Workshop ID або назвою мода. Якщо якусь теку не знайдено, сервер не запуститься. Відредагуйте кожен мод і вкажіть його <code>@folderName</code>.',
    clientServer: 'Моди клієнта й сервера (-mod=)',
    serverOnly: 'Моди лише для сервера (-serverMod=)',
    clientServerEmpty: 'Немає увімкнених модів клієнта й сервера з @folderName',
    serverOnlyEmpty: 'Немає увімкнених модів лише для сервера з @folderName',
  },
  fields: {
    name: 'Назва мода',
    folder: 'Назва @теки',
    loadTarget: 'Ціль завантаження',
  },
  validation: {
    nameRequired: 'Вкажіть назву мода.',
    folderRequired: 'Вкажіть назву теки мода.',
    folderFormat: 'Назва теки мода має починатися з @ і містити ще хоча б один символ.',
    folderForbidden: 'Назва теки мода містить заборонені символи.',
  },
  edit: {
    title: 'Редагувати мод',
    description: 'Змініть назву, <code>@folderName</code> і ціль запуску',
    folderHint: 'Має починатися з @ і збігатися з назвою теки мода на диску.',
    save: 'Зберегти зміни',
    failed: 'Не вдалося оновити мод',
  },
  addMod: {
    description:
      'Знайдіть елемент чи колекцію Steam Workshop за посиланням, виконайте пошук у Workshop або зареєструйте локальний мод',
    tabsLabel: 'Джерело мода',
    tabs: {
      url: 'URL / ID / колекція',
      search: 'Пошук у Workshop',
      local: 'Локальний мод',
    },
    titles: {
      clientServer: 'Додати мод клієнта й сервера',
      serverOnly: 'Додати мод лише для сервера',
      clientOptional: 'Додати необов’язковий клієнтський мод',
    },
    selectItem: 'Вибрати {{name}}',
    itemId: 'ID: {{id}}',
    alreadyAdded: 'Уже додано',
    markInstalled: 'Позначити як уже встановлений',
    local: {
      namePlaceholder: 'напр. Власні скрипти сервера',
      folderPlaceholder: 'напр. @ServerCustomScripts',
      folderHint: 'Має починатися з @ і збігатися з текою в каталозі встановлення сервера.',
      submit: 'Додати локальний мод',
      failed: 'Не вдалося додати локальний мод',
    },
    url: {
      label: 'URL Steam Workshop або PublishedFileId',
      placeholder:
        'напр. 1559212036 або https://steamcommunity.com/sharedfiles/filedetails/?id=1559212036',
      lookup: 'Знайти',
      collection: 'Колекція: <title>{{title}}</title>',
      collectionFallback: 'Колекція Steam Workshop',
      resolved_one: 'Знайдено {{count}} мод DayZ',
      resolved_few: 'Знайдено {{count}} моди DayZ',
      resolved_many: 'Знайдено {{count}} модів DayZ',
      resolved_other: 'Знайдено модів DayZ: {{count}}',
      skippedTitle: 'Елементи не для DayZ відфільтровано',
      skipped_one: 'Пропущено {{count}} елемент: він не для DayZ (AppID 221100) або недоступний.',
      skipped_few: 'Пропущено {{count}} елементи: вони не для DayZ (AppID 221100) або недоступні.',
      skipped_many:
        'Пропущено {{count}} елементів: вони не для DayZ (AppID 221100) або недоступні.',
      skipped_other:
        'Пропущено елементів: {{count}}. Вони не для DayZ (AppID 221100) або недоступні.',
      markInstalledHint: 'Задати стан «Актуальний» замість «Не синхронізовано»',
      addSelected: 'Додати вибраний мод',
      addCount_one: 'Додати {{count}} мод',
      addCount_few: 'Додати {{count}} моди',
      addCount_many: 'Додати {{count}} модів',
      addCount_other: 'Додати модів: {{count}}',
      inputRequired: 'Введіть URL Steam Workshop або PublishedFileId.',
      inputInvalid: 'Введіть числовий Workshop ID або URL Workshop на steamcommunity.com.',
      lookupFailed: 'Не вдалося знайти елемент у Workshop',
      addFailed: 'Не вдалося додати мод',
      collectionFailed: 'Не вдалося імпортувати колекцію',
    },
    search: {
      label: 'Пошук у Steam Workshop для DayZ',
      placeholder: 'напр. CF, Community Online Tools, Trader…',
      submit: 'Шукати',
      apiKeyTitle: 'Потрібен ключ Steam Web API',
      apiKeyLink: 'Налаштуйте ключ Steam Web API у налаштуваннях Steam',
      apiKeyBody:
        'Пошук у Workshop за ключовими словами потребує ключа Steam Web API, зашифрованого в сховищі Aegis. Без ключа моди можна додати на вкладці «URL / ID / колекція».',
      noResults: 'Відповідних елементів DayZ у Workshop не знайдено.',
      markInstalledHint: 'Задати стан «Актуальний»',
      addSelected: 'Додати вибрані',
      addCount_one: 'Додати {{count}} мод',
      addCount_few: 'Додати {{count}} моди',
      addCount_many: 'Додати {{count}} модів',
      addCount_other: 'Додати модів: {{count}}',
      searchFailed: 'Не вдалося виконати пошук у Workshop',
      addFailed: 'Не вдалося додати вибрані моди',
    },
  },
  import: {
    title: 'Імпорт пресету модів',
    description:
      'Імпортуйте JSON-пресет лаунчера DayZ із клієнтськими й серверними модами зі Steam Workshop.',
    submit: 'Імпортувати пресет',
    lockedHint: 'Не можна імпортувати моди, поки сервер активний',
    lockedBody:
      'Налаштування модів не можна змінювати, поки процес сервера активний. Зупиніть сервер, щоб імпортувати пресети.',
    tabsLabel: 'Спосіб імпорту пресету',
    tabs: {
      file: 'Завантажити файл',
      json: 'Вставити JSON',
    },
    fileLabel: 'Файл пресету (.json)',
    fileHint: 'Виберіть або перетягніть JSON-файл пресету лаунчера DayZ розміром до 2 МБ.',
    jsonLabel: 'Вміст JSON пресету',
    replaceTitle: 'Замінити моди зі Steam Workshop',
    replaceDescription_one:
      '{{count}} мод зі Steam Workshop, якого немає в пресеті, буде прибрано з цього сервера. Уже встановлені моди зберігають свої налаштування.',
    replaceDescription_few:
      '{{count}} моди зі Steam Workshop, яких немає в пресеті, буде прибрано з цього сервера. Уже встановлені моди зберігають свої налаштування.',
    replaceDescription_many:
      '{{count}} модів зі Steam Workshop, яких немає в пресеті, буде прибрано з цього сервера. Уже встановлені моди зберігають свої налаштування.',
    replaceDescription_other:
      'Модів зі Steam Workshop, яких немає в пресеті, буде прибрано з цього сервера: {{count}}. Уже встановлені моди зберігають свої налаштування.',
    replaceConfirm: 'Замінити моди',
    failed: 'Не вдалося імпортувати пресет модів',
    fileReadError: 'Не вдалося прочитати вибраний файл. Виберіть його ще раз.',
    emptyPreset: 'Пресет не містить модів (steamWsMods і steamWsServerMods порожні).',
    invalidJson: 'Неправильний синтаксис JSON',
    invalidJsonDetail: 'Неправильний синтаксис JSON: {{message}}',
    strategy: {
      title: 'Спосіб імпорту',
      merge: 'Об’єднати з наявними',
      mergeHint: 'Додає нові моди, пропускає дублікати. Наявний порядок зберігається.',
      replace: 'Замінити всі моди зі Steam Workshop',
      replaceHint:
        'Моди зі Steam Workshop стають у порядку пресету; моди, яких у ньому немає, прибираються. Встановлені моди зберігають свої налаштування, а локальні – свою позицію.',
    },
    diff: {
      title: 'Перегляд змін',
      clientServerTotal: 'Клієнт і сервер: {{total}}',
      serverOnlyTotal: 'Лише сервер: {{total}}',
      toAdd: 'Додати',
      installed: 'Встановлені',
      toRemove: 'Прибрати',
      skipped: 'Пропущені',
      duplicates_one:
        '{{count}} дублікат у пресеті буде проігноровано; для кожного Workshop ID береться перше входження.',
      duplicates_few:
        '{{count}} дублікати в пресеті буде проігноровано; для кожного Workshop ID береться перше входження.',
      duplicates_many:
        '{{count}} дублікатів у пресеті буде проігноровано; для кожного Workshop ID береться перше входження.',
      duplicates_other:
        'Дублікатів у пресеті буде проігноровано: {{count}}; для кожного Workshop ID береться перше входження.',
      statusNew: 'Новий',
      statusInstalled: 'Уже встановлено',
      statusRemoved: 'Буде прибрано',
    },
  },
  export: {
    title: 'Експорт пресету модів',
    description: 'Створіть і завантажте JSON-пресет лаунчера DayZ із модами зі Steam Workshop.',
    download: 'Завантажити пресет',
    includeDisabled: 'Включити вимкнені моди',
    includeDisabledHint:
      'Якщо не позначено, до пресету потраплять лише увімкнені моди зі Steam Workshop. Локальні моди не експортуються ніколи. Пресети не зберігають стан увімкнення, тому вимкнені моди імпортуються як увімкнені.',
    total: 'Усього до експорту',
    emptyTitle: 'Немає модів для експорту',
    emptyBody:
      'Немає увімкнених модів зі Steam Workshop для експорту. Увімкніть моди або позначте «Включити вимкнені моди».',
    listTitle: 'Моди для експорту ({{total}})',
    itemMetaDisabled: 'ID: {{id}} • {{target}} • (вимкнено)',
    disabled: 'Вимкнено',
    failed: 'Не вдалося експортувати пресет модів',
  },
  errors: {
    toggleFailed: 'Не вдалося перемкнути мод',
    markSyncedFailed: 'Не вдалося позначити мод синхронізованим',
    removeFailed: 'Не вдалося прибрати мод',
    reorderFailed: 'Не вдалося зберегти порядок завантаження',
    updateCheckFailed: 'Не вдалося перевірити оновлення',
  },
  diskStatus: {
    missing: 'Немає на диску',
    broken_link: 'Пошкоджене посилання',
    key_missing: 'Немає .bikey',
    real_folder: 'Справжня тека',
    real_folder_hint: 'Замість посилання на завантаження Workshop існує справжня тека.',
  },
  sync: {
    downloadAction: 'Завантажити / Оновити',
    downloadAll: 'Завантажити / Оновити всі',
    verifyAction: 'Перевірити файли',
    verifyAll: 'Перевірити моди',
    installAfterAdd: 'Встановити через SteamCMD після додавання',
    installAfterAddHint:
      'Автоматично завантажує файли Workshop, створює посилання @теки та копіює .bikey.',
    downloadStartedTitle: 'Завантаження мода розпочато',
    downloadStartedDescription: 'SteamCMD завантажує й підключає «{{name}}» у фоні.',
    batchStartedTitle: 'Пакетне завантаження модів розпочато',
    batchStartedDescription: 'SteamCMD завантажує відсутні й застарілі моди в одному сеансі.',
    verifyStartedTitle: 'Перевірку модів розпочато',
    verifySingleDescription: 'Перевіряємо файли, посилання та .bikey для «{{name}}».',
    verifyAllDescription:
      'Перевіряємо файли, посилання та .bikey для всіх увімкнених модів Workshop.',
    downloadFailed: 'Не вдалося запустити завантаження мода',
    verifyFailed: 'Не вдалося запустити перевірку модів',
  },
};
