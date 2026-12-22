// Ukrainian strings for the shell area (R13 part C). Terms: docs/product/translations.md section 5.
export const shellUkUA = {
  nav: {
    dashboard: 'Панель керування',
    system: 'Телеметрія системи',
    players: 'Гравці',
    mods: 'Моди',
    maintenance: 'Обслуговування',
    audit: 'Журнал аудиту',
    logsRpt: 'Журнали сервера',
    logsAdm: 'Журнали адміністрування',
    logsScript: 'Журнали скриптів',
    logsCrash: 'Журнали збоїв',
    worldMap: 'Тактична мапа',
    worldLoot: 'Теплова мапа луту',
    economyTypes: 'Редактор types',
    economySpawnableTypes: 'Spawnable-типи',
    profile: 'Профіль оператора',
    settingsServer: 'Налаштування',
    settingsSteam: 'SteamCMD і Workshop',
    settingsApp: 'Налаштування застосунку',
    settingsDiscord: 'Вебхуки Discord',
    settingsOperators: 'Оператори консолі',
    settingsAutomation: 'Автоматизація і watchdog',
    settingsBackups: 'Резервні копії',
  },
  navSections: {
    overview: { title: 'Огляд', ariaLabel: 'Навігація: огляд' },
    operations: { title: 'Операції', ariaLabel: 'Навігація: операції' },
    observability: { title: 'Моніторинг', ariaLabel: 'Навігація: моніторинг' },
    world: { title: 'Світ', ariaLabel: 'Навігація: світ' },
    configuration: { title: 'Конфігурація', ariaLabel: 'Навігація: конфігурація' },
    infrastructure: { title: 'Інфраструктура', ariaLabel: 'Навігація: інфраструктура' },
    appliance: { title: 'Застосунок', ariaLabel: 'Навігація: застосунок' },
    account: { title: 'Обліковий запис', ariaLabel: 'Навігація: обліковий запис' },
  },
  sidebar: {
    backToServerConsole: 'Назад до консолі сервера',
    operatorScope: 'Рівень оператора',
    consoleScope: 'Рівень консолі',
    serverConsole: 'Консоль сервера',
    guideTitle: 'Посібник з експлуатації',
    guideText: 'Панель керування та діагностична телеметрія виділених серверів DayZ.',
    noServerReason: 'Зареєструйте сервер, щоб користуватися цими сторінками',
    loadFailedReason: 'Не вдалося завантажити сервери, тому ці сторінки недоступні',
    mobileNavigation: 'Мобільна навігація',
    primaryNavigation: 'Основна навігація',
    homeLink: 'Панель керування консолі Aegis',
    logoSubtitle: 'КОНСОЛЬ',
    closeNavigation: 'Закрити навігацію',
  },
  header: {
    workspace: 'Робочий простір',
    servers: 'Сервери',
    settings: 'Налаштування',
    applianceAdministration: 'Адміністрування застосунку',
    applianceAdministrationLabel: 'Адміністрування застосунку',
    breadcrumb: 'Навігаційний ланцюжок',
    toggleNavigation: 'Показати або сховати меню',
    help: 'Документація та довідка',
    notificationsEmpty: 'Сповіщень поки немає',
    notificationsEmptyDescription: 'Тут з’являтимуться попередження сервера й оновлення операцій',
    operatorFallback: 'Оператор',
    greeting: {
      title: 'Вітаємо в консолі Aegis, {{name}}',
      description:
        'Перегляньте FAQ оператора: керування сервером, ключі модів і усунення несправностей.',
      action: 'Відкрити FAQ',
    },
  },
  serverSelector: {
    select: 'Вибрати сервер DayZ',
    noServer: 'Серверів немає',
    loadFailed: 'Не вдалося завантажити сервери',
    status: 'Стан: {{status}}.',
    statusWithExit: 'Стан: {{status}}. {{exit}}.',
    instances: 'Екземпляри серверів',
    filter: 'Фільтр серверів…',
    noMatches: 'Сервери не знайдено',
    port: 'Порт: {{port}}',
    addServer: 'Додати сервер',
  },
  userProfile: {
    viewProfile: 'Профіль і параметри',
    signOut: 'Вийти',
    roles: {
      root: 'root',
      admin: 'Адміністратор',
      setup: 'Налаштування',
    },
  },
  emptyServers: {
    title: 'Немає зареєстрованих серверів DayZ',
    description:
      'Панель керування Aegis ініціалізовано без серверів. Зареєструйте перший виділений сервер DayZ, щоб керувати місіями, портами, модами й стежити за його роботою.',
    addServer: 'Додати сервер DayZ',
  },
  connection: {
    reconnecting: 'Перепідключення…',
    lost: 'З’єднання втрачено',
  },
  tasks: {
    indicatorLabel: 'Виконується фонових завдань: {{count}}',
    runningCount: 'Виконується: {{count}}',
    panelTitle: 'Фонові завдання',
    cancelFailed: 'Не вдалося скасувати завдання',
    succeededTitle: 'Фонове завдання завершено',
    failedTitle: 'Фонове завдання не вдалося',
    partialTitle: 'Фонове завдання завершено з помилками',
    downloadingProgress: 'Завантаження {{current}} з {{total}} модів',
    pillCompact: '{{current}}/{{total}}',
    currentMod: 'Зараз: {{name}}',
    stageWithTime: '{{stage}}, {{elapsed}}',
    progressActive: '{{percent}}%, виконується',
    modsInstalled: 'Встановлено модів: {{done}} з {{total}}',
    showMods: 'Показати моди ({{count}})',
    hideMods: 'Сховати моди',
    showFinished: 'Показати завершені',
    andMore: 'та ще {{count}}',
    elapsed: {
      seconds: '{{s}} с',
      minutes: '{{m}} хв {{s}} с',
      hours: '{{h}} год {{m}} хв',
    },
    stage: {
      queued: 'У черзі',
      downloading: 'Завантаження',
      linking: 'Підключення',
      keys: 'Копіювання ключів',
      done: 'Готово',
      failed: 'Помилка',
    },
  },
  errorPage: {
    technicalDetails: 'Технічні подробиці',
    technicalDetailsText: 'Текст технічних подробиць',
    copy: 'Копіювати',
    copied: 'Скопійовано',
    copyFailed: 'Не вдалося скопіювати',
    copiedStatus: 'Подробиці скопійовано',
    copyFailedStatus: 'Не вдалося скопіювати подробиці',
  },
  crash: {
    documentTitle: 'Щось пішло не так · Aegis',
    label: 'ПОМИЛКА',
    title: 'Щось пішло не так',
    descriptionRetry:
      'У консолі сталася неочікувана проблема. Спробуйте ще раз або перезавантажте консоль.',
    descriptionReload:
      'У консолі сталася неочікувана проблема. Перезавантажте консоль, щоб продовжити.',
    hint: 'Якщо проблема не зникає, зверніться до адміністратора.',
    reload: 'Перезавантажити консоль',
    retry: 'Спробувати ще раз',
    unknownError: 'Під час маршрутизації сталася неочікувана помилка.',
    route: 'Маршрут: {{path}}',
    time: 'Час: {{time}}',
  },
  notFound: {
    documentTitle: 'Сторінку не знайдено',
    label: 'ПОМИЛКА 404',
    title: 'Сторінку не знайдено',
    description: 'Сторінка, яку ви шукаєте, не існує або була переміщена.',
    backToDashboard: 'До панелі керування',
    goBack: 'Назад',
    pathLabel: 'Шлях',
    hint: 'Якщо ви ввели адресу вручну, перевірте її та спробуйте ще раз.',
  },
  placeholder: {
    badge: 'Заплановано',
    pages: {
      system: {
        title: 'Телеметрія системи',
        description:
          'Загальні ресурси хоста, споживання процесу сервера DayZ і служби менеджера в часі.',
      },
      audit: {
        title: 'Потік подій аудиту',
        description:
          'Журнал аудиту з повнотекстовим пошуком: дії операторів, входи й автоматичні фонові завдання.',
      },
      logsRpt: {
        title: 'Журнали RPT сервера',
        description: 'Журнали рушія в реальному часі: діагностика та дані про геометрію зіткнень.',
      },
      logsAdm: {
        title: 'Журнали адміністрування',
        description:
          'Події боїв гравців у реальному часі, відстеження шкоди, підключення та відключення.',
      },
      logsScript: {
        title: 'Журнали скриптового рушія',
        description:
          'Вивід скриптів Enforce у реальному часі, трасування виконання модів і необроблені винятки.',
      },
      worldMap: {
        title: 'Тактична ГІС-мапа світу',
        description:
          'Інтерактивна мапа світу високої роздільності з відстеженням об’єктів у реальному часі та навігацією за координатами.',
      },
      worldLoot: {
        title: 'Теплова мапа луту Central Economy',
        description: 'Щільність розподілу луту та кластери рівнів на мапі.',
      },
      economyTypes: {
        title: 'Редактор types',
        description:
          'Швидкий віртуалізований редактор types.xml з перевіркою XML-схеми перед збереженням і відкатом змін.',
      },
      economySpawnableTypes: {
        title: 'Редактор spawnable types',
        description:
          'Налаштування cfgspawnabletypes.xml: обвіси зброї, деталі транспорту й набори вантажу.',
      },
      settingsApp: {
        title: 'Налаштування застосунку Aegis',
        description:
          'Порт вебсервера служби, довіра до зворотного проксі, керування WAL бази даних і перемикачі модулів.',
      },
      settingsDiscord: {
        title: 'Сповіщення Discord',
        description:
          'Вихідні вебхуки для оголошень життєвого циклу, попереджень адміністраторам і стану, що оновлюється кожні 30 секунд.',
      },
      settingsOperators: {
        title: 'Оператори консолі',
        description: 'Керування обліковими записами адміністраторів і нагляд за сеансами.',
      },
      settingsAutomation: {
        title: 'Автоматизація і watchdog',
        description:
          'Заплановані перезапуски за cron з попередженнями гравцям і трирівневі перевірки стану watchdog.',
      },
      settingsBackups: {
        title: 'Резервні копії та зберігання',
        description:
          'Автоматичні знімки даних сервера, правила зберігання й відновлення в один клік.',
      },
    },
  },
  forms: {
    noChanges: 'Немає змін для збереження',
    discard: {
      title: 'Відкинути незбережені зміни?',
      description: 'У вас є незбережені зміни. Якщо продовжити, їх буде втрачено.',
      keepEditing: 'Продовжити редагування',
      confirm: 'Відкинути зміни',
    },
  },
  markdown: {
    noMatchesTitle: 'Нічого не знайдено в документації',
    noMatchesDescription: 'Розділів за запитом «{{query}}» не знайдено. Спробуйте інше слово.',
  },
  errors: {
    operationFailed: 'Операція не вдалася',
    unexpected: 'Сталася неочікувана помилка. Спробуйте ще раз.',
    couldNotLoadData: 'Не вдалося завантажити дані',
  },
  serverEvents: {
    restartStartFailed: {
      title: 'Сервер зупинився, але не запустився знову',
      description:
        '{{message}} Перевірте параметри запуску, потім запустіть його плиткою «Запустити сервер».',
    },
    restartFailed: {
      title: 'Запланований перезапуск не виконано',
      description: '{{message}} Сервер досі працює; примусова зупинка досі доступна.',
    },
    stopFailed: {
      title: 'Заплановану зупинку не виконано',
      description: '{{message}} Сервер досі працює; примусова зупинка досі доступна.',
    },
  },
  serverExit: {
    exitCode: 'код виходу {{code}}',
    label: '{{reason}} ({{detail}})',
    description: '{{label}} о {{at}}',
  },
};
