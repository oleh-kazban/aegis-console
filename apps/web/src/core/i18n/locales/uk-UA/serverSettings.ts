// Ukrainian strings for the serverSettings area (R13 part C). Terms: docs-internal/product/translations.md section 5.
export const serverSettingsUkUA = {
  errors: {
    noActiveServer: 'Не вибрано активний сервер',
  },
  page: {
    title: 'Налаштування сервера',
    subtitle:
      'Порти, прапорці запуску, BattlEye RCON, шляхи до файлів і serverDZ.cfg для <name>{{name}}</name>.',
    addServer: 'Додати новий сервер',
    notFoundTitle: 'Сервер не знайдено',
    notFoundBody:
      'Не вдалося завантажити конфігурацію вибраного сервера. Можливо, його видалено або ID неправильний.',
    lockedTitle: 'Сервер активний – конфігурацію заблоковано',
    lockedBody:
      'Зараз сервер має стан <status>{{status}}</status>. Назву сервера, мережеві налаштування, облікові дані, шляхи до файлів і параметри запуску заблоковано, щоб не пошкодити стан під час роботи. Поки сервер активний, можна змінити лише опис і вибір сервера за замовчуванням.',
    updateErrorTitle: 'Не вдалося оновити',
    deleteErrorTitle: 'Не вдалося видалити',
    deletedServerFallback: 'Сервер',
  },
  delete: {
    zoneTitle: 'Небезпечна зона',
    title: 'Видалити сервер',
    description:
      'Сервер буде остаточно видалено з консолі Aegis. Файли гри й місії на диску залишаться без змін.',
    lockedHint: 'Перед видаленням сервер потрібно зупинити.',
    button: 'Видалити сервер',
    confirmDescription:
      'Справді видалити «{{name}}»? Сервер буде прибрано з Aegis. Файли гри й місії на диску залишаться без змін. Резервні копії, якщо вони є, залишаться в теці даних Aegis: вони містять паролі сервера, адміністратора та RCON відкритим текстом, а Aegis більше не зможе їх показати чи видалити.',
  },
  validation: {
    nameRequired: 'Назва сервера обов’язкова.',
    installPathRequired: 'Шлях встановлення обов’язковий.',
    gameRconPortsDistinct: 'Ігровий порт і порт RCON мають бути різними.',
    queryPortDistinct: 'Порт запитів має відрізнятися від ігрового порту та порту RCON.',
    portsDistinct: 'Ігровий порт, порт запитів і порт RCON мають бути різними.',
    cpuCountRange:
      'Кількість CPU має бути цілим числом від {{min}} до {{max}} або порожньою для значення рушія за замовчуванням.',
    fpsLimitRange:
      'Обмеження FPS має бути цілим числом від {{min}} до {{max}} або порожнім для значення рушія за замовчуванням.',
    portRange: 'Порт має бути в межах {{min}}–{{max}}.',
    serverName: {
      tooLong: 'Назва сервера не може перевищувати {{max}} символів.',
      controlCharacters: 'Керівні символи (CR, LF, нульові байти) заборонено',
    },
    rconPassword: {
      length: 'Пароль RCON має містити від {{min}} до {{max}} символів',
      characters:
        'Пароль RCON має складатися з друкованих символів ASCII без пробілів, лапок і зворотних скісних рисок',
    },
    rconIp: 'IP RCON має бути дійсною адресою IPv4 (наприклад, 127.0.0.1)',
    publicAddress: 'Публічна адреса має бути адресою IPv4 або іменем хоста, без порту',
  },
  general: {
    title: 'Загальна інформація',
    subtitle: 'Назва сервера, опис і вибір основного сервера',
    nameLabel: 'Назва сервера',
    descriptionLabel: 'Опис',
    descriptionPlaceholder: 'Нотатки або призначення сервера',
    playerLanguageLabel: 'Локаль сервера',
    playerLanguageHint: 'Мова попереджень у грі перед зупинкою або перезапуском.',
    defaultLabel: 'Сервер за замовчуванням',
    defaultDescription: 'Вибирається автоматично, коли консоль відкрито без вказаного сервера',
  },
  network: {
    title: 'Мережа й BattlEye RCON',
    subtitle: 'UDP-порт ігрового рушія DayZ і налаштування BattlEye RCON',
    gamePort: 'Ігровий порт (UDP)',
    rconPort: 'Порт BattlEye RCON',
    rconIp: 'IP прив’язки BattlEye RCON',
    rconPassword: 'Пароль BattlEye RCON',
    passwordPlaceholder: 'Щонайменше 6 символів',
    publicAddress: 'Публічна адреса (необов’язково)',
    publicAddressHint:
      'IP або ім’я хоста, до якого підключаються гравці. Показується на панелі керування й нічого не змінює на сервері.',
    lockedHint:
      'Мережеві порти, IP прив’язки RCON і пароль RCON не можна змінювати, поки процес сервера активний.',
  },
  storage: {
    title: 'Сховище й шляхи файлової системи',
    subtitle: 'Тека встановлення на хості й похідні шляхи даних сервера',
    validate: 'Перевірити шляхи',
    validateHint:
      'Під час перевірки в теках профілю й BattlEye ненадовго створюється й видаляється невеликий тимчасовий файл.',
    validateErrorTitle: 'Не вдалося перевірити шляхи',
    installPath: 'Шлях встановлення',
    installPathPlaceholder: 'напр. C:\\DayZServer',
    profileDirectory: 'Тека профілю',
    battleyeDirectory: 'Тека BattlEye',
    mission: 'Активна місія',
    missionPlaceholder: 'Виберіть місію…',
    missionEmpty: 'У mpmissions/ не знайдено жодної місії',
    executable: 'Виконуваний файл: {{path}}',
    filePresent: '{{file}} є',
    fileMissing: '{{file}} немає',
    status: {
      valid: 'Правильно',
      warning: 'Попередження',
      error: 'Помилка',
      skipped: 'Пропущено',
    },
    issuesTitle: 'Виявлено проблеми',
    issuesBody_one:
      'Один або кілька шляхів DayZ не пройшли перевірку на хості ({{count}} пункт діагностики). Перегляньте виділені пункти нижче.',
    issuesBody_few:
      'Один або кілька шляхів DayZ не пройшли перевірку на хості ({{count}} пункти діагностики). Перегляньте виділені пункти нижче.',
    issuesBody_many:
      'Один або кілька шляхів DayZ не пройшли перевірку на хості ({{count}} пунктів діагностики). Перегляньте виділені пункти нижче.',
    issuesBody_other:
      'Один або кілька шляхів DayZ не пройшли перевірку на хості ({{count}} пункту діагностики). Перегляньте виділені пункти нижче.',
    warningsTitle: 'Перевірено з попередженнями',
    warningsBody_one:
      'Обов’язкові шляхи DayZ пройшли перевірку на <platform>{{platform}}</platform>; є {{count}} попередження, яке не блокує роботу.',
    warningsBody_few:
      'Обов’язкові шляхи DayZ пройшли перевірку на <platform>{{platform}}</platform>; є {{count}} попередження, які не блокують роботу.',
    warningsBody_many:
      'Обов’язкові шляхи DayZ пройшли перевірку на <platform>{{platform}}</platform>; є {{count}} попереджень, які не блокують роботу.',
    warningsBody_other:
      'Обов’язкові шляхи DayZ пройшли перевірку на <platform>{{platform}}</platform>; є {{count}} попередження, які не блокують роботу.',
    verifiedTitle: 'Перевірено',
    verifiedBody:
      'Шляхи встановлення, виконуваного файлу, профілю й місії перевірено на <platform>{{platform}}</platform>.',
  },
  create: {
    title: 'Створити сервер DayZ',
    description: 'Зареєструвати новий керований сервер DayZ Dedicated Server',
    namePlaceholder: 'напр. DayZ Namalsk Hardcore',
    descriptionPlaceholder: 'Необов’язковий опис або нотатки',
    gamePort: 'Ігровий порт',
    rconPort: 'Порт RCON',
    queryPort: 'Порт запитів Steam (необов’язково)',
    queryPortHint:
      'Зберігається в serverDZ.cfg. Залиште порожнім, щоб узяти значення із serverDZ.cfg або вільний порт.',
    rconPassword: 'Пароль RCON',
    storageHeading: 'Сховище й шляхи',
    launchHint:
      'Нові сервери запускаються зі стандартними параметрами запуску рушія (<code>-cpuCount=4 -doLogs -adminLog -netLog</code>). Змініть їх у налаштуваннях сервера після створення.',
    defaultLabel: 'Сервер за замовчуванням',
    defaultDescription: 'Зробити цей сервер основним сервером за замовчуванням',
    submit: 'Створити сервер',
    errorTitle: 'Не вдалося створити сервер',
  },
  launch: {
    title: 'Параметри запуску рушія',
    subtitle: 'Параметри, які передаються виконуваному файлу сервера DayZ під час запуску',
    cpuCount: 'Кількість CPU',
    fpsLimit: 'Обмеження FPS',
    engineDefault: 'Значення рушія',
    hint: '<cpu>-cpuCount</cpu> обмежує кількість ядер CPU сервера (1–64); <fps>-limitFPS</fps> обмежує частоту симуляції сервера (1–200). Залиште порожнім для значення рушія за замовчуванням.',
    loading: 'Завантаження скомпільованої команди',
    unavailableTitle: 'Скомпільована команда недоступна',
    unavailableBody:
      'Не вдалося завантажити попередній перегляд команди запуску. Параметри запуску все одно можна зберегти.',
    options: {
      doLogs: {
        label: 'Журнали сервера',
        description: 'Записувати журнал сервера .RPT і журнали скриптів у теку профілю.',
      },
      adminLog: {
        label: 'Журнал адміністратора',
        description: 'Записувати в журнал .ADM підключення гравців, чат, убивства й влучання.',
      },
      netLog: {
        label: 'Мережевий журнал',
        description: 'Записувати статистику мережевого трафіку для пошуку причин розсинхронізації.',
      },
      freezeCheck: {
        label: 'Перевірка зависань',
        description:
          'Зупиняти сервер і записувати дамп, коли він зависає довше ніж на п’ять хвилин.',
      },
      scriptDebug: {
        label: 'Налагодження скриптів',
        description:
          'Додаткова діагностика скриптів. Знижує продуктивність; не для робочих серверів.',
      },
      filePatching: {
        label: 'Підміна файлів',
        description:
          'Завантажувати розпаковані непідписані дані. Лише для розробки – ризик для безпеки на робочих серверах.',
      },
    },
  },
  command: {
    region: 'Скомпільована команда запуску',
    heading: 'Скомпільована команда',
    unsaved: 'Не збережено',
    copied: 'Скопійовано',
    arguments: 'Аргументи',
    workingDirectory: 'Робоча тека: <cwd>{{cwd}}</cwd>',
    notLaunchable: 'З цими налаштуваннями сервер не можна запустити',
    review: 'Перевірте перед запуском',
    openMods: 'Відкрити сторінку модів',
    details: 'Показати подробиці',
    sources: {
      managed: 'Aegis',
      mods: 'Моди',
      operator: 'Параметри',
    },
  },
  config: {
    subtitle: 'Вихідна конфігурація сервера DayZ',
    subtitleSourceOfTruth: 'Вихідна конфігурація сервера DayZ. Джерелом істини є файл на диску.',
    loadErrorTitle: 'Не вдалося завантажити serverDZ.cfg',
    loadErrorFallback: 'Не вдалося прочитати файл конфігурації.',
    createFromTemplate: 'Створити із шаблону',
    history: 'Історія',
    validate: 'Перевірити',
    done: 'Готово',
    conflictTitle: 'serverDZ.cfg змінено на диску',
    conflictBody:
      'Файл змінено після того, як ви почали редагування. «Перезавантажити» скасовує ваші зміни; «Перезаписати» замінює файл вашим текстом.',
    reload: 'Перезавантажити',
    overwrite: 'Перезаписати',
    lastChange: 'Остання зміна: {{source}}',
    lastChangeBy: 'Остання зміна: {{source}}, автор: {{author}}',
    editorLabel: 'Вміст serverDZ.cfg',
    takeoverTitle: 'Перейняти редагування?',
    takeoverDescription:
      '{{name}} втратить блокування редагування й усі незбережені зміни у своєму редакторі.',
    takeOver: 'Перейняти',
    discardTitle: 'Відкинути незбережені зміни?',
    discardDescription: 'Ваші зміни в serverDZ.cfg буде втрачено, а блокування редагування знято.',
    discard: 'Відкинути зміни',
    restoreTitle: 'Відновити цю версію?',
    restoreDescription:
      'serverDZ.cfg буде замінено версією від {{time}}. Незбережені зміни в редакторі буде скасовано.',
    restore: 'Відновити',
    overwriteTitle: 'Перезаписати зміни на диску?',
    overwriteDescription:
      'Зміни, зроблені поза цим редактором, буде замінено вашим текстом. Резервну копію поточного файлу буде збережено.',
    errors: {
      syncFailed: 'Не вдалося синхронізувати serverDZ.cfg',
      validationFailed: 'Перевірка не пройшла',
      startEditingFailed: 'Не вдалося почати редагування',
      saveFailed: 'Не вдалося зберегти',
      reloadFailed: 'Не вдалося перезавантажити serverDZ.cfg з диска.',
      restoreFailed: 'Не вдалося відновити',
    },
    lock: {
      runningTitle: 'Зупиніть сервер, щоб редагувати',
      runningBody: 'Поки сервер працює, serverDZ.cfg доступний лише для читання.',
      lockedByOtherTitle: 'Редагує {{name}} з {{time}}',
      lockedByOtherBody:
        'Файл доступний вам лише для читання, доки інший сеанс не завершить редагування або ви його не переймете.',
      lostTitle: 'Блокування редагування втрачено',
      dismiss: 'Закрити',
      lostTookOver:
        '{{name}} перейняв редагування. Незбережені зміни не записано; вони залишаться видимими лише для читання, доки ви не закриєте це повідомлення.',
      lostExpired:
        'Ваш сеанс редагування завершився. Незбережені зміни не записано; вони залишаться видимими лише для читання, доки ви не закриєте це повідомлення.',
      missingTitle: 'serverDZ.cfg не існує',
      missingRunning: 'Зупиніть сервер, щоб створити файл із шаблону Aegis.',
      missingStopped:
        'Створіть його із шаблону Aegis, а потім перегляньте й збережіть налаштування.',
    },
    diagnostics: {
      serverSource: 'Перевірка сервером',
      liveSource: 'Перевірки наживо',
      serverNoProblems: 'Перевірка сервером: проблем не знайдено.',
      liveNoProblems: 'Перевірки наживо: проблем не знайдено.',
      region: 'Проблеми конфігурації',
      errors_one: '{{count}} помилка',
      errors_few: '{{count}} помилки',
      errors_many: '{{count}} помилок',
      errors_other: '{{count}} помилки',
      warnings_one: '{{count}} попередження',
      warnings_few: '{{count}} попередження',
      warnings_many: '{{count}} попереджень',
      warnings_other: '{{count}} попередження',
      position: 'Рд {{line}}, Ст {{column}}',
      errorPrefix: 'Помилка: ',
      warningPrefix: 'Попередження: ',
      messages: {
        UNTERMINATED_STRING: 'Рядок не закрито подвійною лапкою',
        UNTERMINATED_COMMENT: 'Блоковий коментар не закрито символами */',
        UNEXPECTED_CLOSING_BRACE: 'Неочікувана «}» без відповідного класу',
        MISSING_CLASS_NAME: 'Після «:» очікується назва базового класу',
        NESTED_ARRAY_UNSUPPORTED: 'Вкладені масиви не підтримуються',
        UNCLOSED_ARRAY: 'Масив не закрито символом «}»',
      },
    },
    revisions: {
      unavailable: 'Історія версій недоступна',
      empty: 'Ще не записано жодної версії.',
      region: 'Історія версій',
      unknownAuthor: 'Невідомий автор',
      compared: 'Версію від {{time}} порівняно з поточним текстом',
      sideBySide: 'Поруч',
      unified: 'Об’єднано',
      editToRestore: 'Натисніть «Редагувати», щоб відновити версію.',
      revisionUnavailable: 'Версія недоступна',
      diffLabel: 'Відмінності між вибраною версією й поточним текстом',
      sources: {
        editor: 'Збережено в редакторі',
        restore: 'Відновлено версію',
        template: 'Створено із шаблону',
        external: 'Змінено поза Aegis',
      },
    },
  },
};
