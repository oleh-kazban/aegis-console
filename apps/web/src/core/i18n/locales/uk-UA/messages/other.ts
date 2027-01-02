// Ukrainian field errors, client errors and server states (R13 part C).
// Terms: docs-internal/product/translations.md section 5.
export const validationUkUA = {
  REQUIRED: 'Це поле обов’язкове.',
  STRING_TOO_SHORT: 'Мінімальна кількість символів: {{min}}.',
  STRING_TOO_LONG: 'Максимальна кількість символів: {{max}}.',
  NUMBER_TOO_SMALL: 'Порт має бути в межах {{min}}–65535.',
  NUMBER_TOO_LARGE: 'Порт має бути в межах 1024–{{max}}.',
  INVALID_UUID: 'Неправильний формат ID. Потрібен дійсний UUID.',
  PORTS_NOT_DISTINCT: 'Ігровий порт, порт запитів і порт RCON мають бути різними.',
  SERVER_NAME_CONFLICT: 'Сервер з назвою «{{name}}» уже існує.',
  SERVER_PORT_COLLISION: 'Порт {{port}} уже використовує сервер «{{occupiedBy}}».',
  QUERY_PORT_CFG_IN_USE:
    'Сервер «{{name}}» працює з цієї теки й використовує той самий serverDZ.cfg. Зупиніть його або залиште це поле порожнім.',
  QUERY_PORT_CFG_COLLISION:
    'serverDZ.cfg задає steamQueryPort {{port}}, який уже використовує сервер «{{occupiedBy}}». Укажіть інший порт.',
  QUERY_PORT_CFG_NOT_DISTINCT:
    'serverDZ.cfg задає steamQueryPort {{port}}, а це ігровий порт або порт RCON цього сервера. Укажіть інший порт.',
  PATH_TRAVERSAL_FORBIDDEN: 'Перехід між теками (..) заборонено.',
  PATH_NULL_BYTES_FORBIDDEN: 'Нульові байти в шляхах заборонено.',
  PATH_INVALID_CHARS: 'Шлях містить символи, неприпустимі у файловій системі.',
  PATH_INVALID_COLON: 'Двокрапка дозволена лише після літери диска Windows.',
  INVALID_TYPE: 'Указано неправильне значення.',
  INVALID_VALUE: '{{message}}',
  INVALID_STEAMCMD_PATH: '{{message}}',
  STORAGE_PATH_INVALID: '{{message}}',
  STORAGE_PATH_NOT_WRITABLE: '{{message}}',
  INSUFFICIENT_STORAGE_SPACE: '{{message}}',
  AUTH_PASSWORD_MISMATCH: 'Поточний пароль неправильний.',
  AUTH_USERNAME_TAKEN: 'Це ім’я користувача вже зайняте',
  AUTH_EMAIL_TAKEN: 'Ця електронна пошта вже використовується іншим обліковим записом',
  AUTH_PASSWORD_UNCHANGED: 'Новий пароль має відрізнятися від тимчасового',
  RESTART_SCHEDULE_TIME_CONFLICT: 'Перезапуск о {{timeOfDay}} уже заплановано.',
};

export const clientErrorsUkUA = {
  CONNECTION_LOST: {
    title: 'Проблема зі з’єднанням',
    description:
      'Не вдається з’єднатися із сервером Aegis. Перевірте, чи він працює, і спробуйте ще раз.',
  },
  REQUEST_TIMED_OUT: {
    title: 'Немає відповіді вчасно',
    description:
      'Сервер не відповів вчасно. Дія може досі виконуватися. Перевірте це, перш ніж пробувати знову.',
  },
  UNEXPECTED_RESPONSE: {
    title: 'Неочікувана відповідь',
    description:
      'Сервер Aegis надіслав відповідь, яку застосунок не може прочитати. Спробуйте ще раз і перевірте проксі перед сервером, якщо він є.',
  },
};

export const serverStatusUkUA = {
  running: 'Працює',
  starting: 'Запускається',
  stopping: 'Зупиняється',
  stopped: 'Зупинено',
  failed: 'Збій',
};

export const serverExitReasonUkUA = {
  start_failed: 'Не вдалося запустити',
  crashed: 'Аварійно завершився',
  exited_while_offline: 'Завершився, поки Aegis був вимкнений',
  force_stopped: 'Примусово зупинено',
  stopped: 'Зупинено через RCON',
  shutdown_timeout: 'Завершено примусово після тайм-ауту вимкнення',
  stopped_outside: 'Зупинено не через Aegis',
};

export const serverAutoStartUkUA = {
  gaveUp: 'Перезапуски припинено',
  notStarted: 'Не запущено автоматично: {{reason}}',
  description: '{{label}}. {{body}} ({{at}})',
  reason: {
    gave_up: 'досягнуто межі перезапусків',
    backup: 'тривало створення резервної копії',
    restore: 'тривало відновлення з копії',
    wipe: 'тривав вайп',
    unfinished_file_change: 'зміну файлів не завершено',
    steamcmd_task: 'SteamCMD змінював файли',
    config_edit: 'serverDZ.cfg редагували',
    launch_not_ready: 'команда запуску не готова',
    port_in_use: 'порт запитів уже відповідає',
    state_unknown: 'стан сервера невідомий',
    start_failed: 'сервер не запустився',
    other: 'неочікувана помилка',
  },
  body: {
    gave_up:
      'Сервер знову дав збій після 3 автоматичних перезапусків за 10 хвилин. Перевірте журнали, а потім запустіть його плиткою «Запустити сервер».',
    backup: 'Тривало створення резервної копії. Запустіть сервер, коли воно завершиться.',
    restore: 'Тривало відновлення з копії. Запустіть сервер, коли воно завершиться.',
    wipe: 'Тривав вайп. Запустіть сервер, коли він завершиться.',
    unfinished_file_change:
      'Зміну файлів сервера не завершено. Усуньте це, перш ніж запускати сервер.',
    steamcmd_task:
      'Завдання SteamCMD змінювало файли сервера. Запустіть сервер, коли завдання завершиться.',
    config_edit: 'serverDZ.cfg редагували. Запустіть сервер, коли редагування завершиться.',
    launch_not_ready:
      'Команда запуску не готова. Перевірте налаштування сервера, а потім запустіть його.',
    port_in_use:
      'Порт запитів уже відповідає, тож сервер, можливо, вже працює. Перевірте хост, перш ніж запускати.',
    state_unknown:
      'Aegis не зміг перевірити, чи сервер уже працює. Перевірте хост, перш ніж запускати.',
    start_failed:
      'Сервер не запустився. Перевірте журнали, а потім запустіть його плиткою «Запустити сервер».',
    other:
      'Aegis не зміг запустити сервер. Спробуйте плитку «Запустити сервер», щоб побачити причину.',
  },
};

export const configPathReasonsUkUA = {
  installPathInvalid: 'Шлях до теки встановлення не є коректним абсолютним шляхом на цьому хості.',
  installDirMissing: 'Тека встановлення не існує на хості.',
  profilePathInvalid: 'Шлях профілю має вказувати на теку всередині теки встановлення.',
  fileNameInvalid: 'Назва файлу конфігурації містить заборонені символи.',
  notRegularFile: '{{fileName}} має бути звичайним файлом, а не посиланням чи текою.',
  notDirectory: 'Замість теки профілю або BattlEye там файл чи посилання.',
  outsideInstall: 'Тека профілю або BattlEye веде за межі теки встановлення.',
  readFailed: 'Не вдалося прочитати serverDZ.cfg. Перевірте права доступу до файлу.',
  rconPasswordInvalid: 'Пароль RCON має символи або довжину, які BattlEye не приймає.',
  rconBindIpInvalid: 'IP-адреса прив’язки RCON не є коректною адресою IPv4.',
};

export const serverFsIssuesUkUA = {
  PATH_LEXICAL_INVALID:
    'Шлях містить неприпустимі символи, переходи між теками (..) або перевищує допустиму довжину.',
  PATH_PLATFORM_MISMATCH: 'Формат шляху не відповідає операційній системі хоста.',
  INSTALL_PATH_NOT_ABSOLUTE: 'Шлях встановлення має бути абсолютним шляхом файлової системи.',
  INSTALL_DIR_MISSING: 'Тека встановлення сервера не існує або недоступна на хості.',
  INSTALL_DIR_NOT_READABLE:
    'Тека встановлення існує, але Aegis не може її прочитати. Перевірте права доступу до теки.',
  INSTALL_PATH_NOT_DIRECTORY: 'Шлях встановлення сервера вказує на файл, а не на теку.',
  EXECUTABLE_MISSING: 'У теці встановлення не знайдено виконуваного файлу DayZ Dedicated Server.',
  EXECUTABLE_NOT_FILE: 'Шлях до виконуваного файлу сервера DayZ не є звичайним файлом.',
  EXECUTABLE_NOT_EXECUTABLE: 'Служба Aegis не має прав на виконання файлу сервера DayZ.',
  PROFILE_PATH_NOT_RELATIVE:
    'Шлях профілю має бути відносним до теки встановлення (наприклад, profiles).',
  PROFILE_SYMLINK_ESCAPE: 'Шлях профілю веде за межі теки встановлення.',
  PROFILE_DIR_MISSING: 'Тека профілю не існує у файловій системі хоста.',
  PROFILE_PATH_NOT_DIRECTORY: 'Шлях профілю вказує на файл, а не на теку.',
  PROFILE_DIR_NOT_WRITABLE: 'Служба Aegis не може записувати в теку профілю.',
  BATTLEYE_DIR_MISSING: 'Теки BattlEye у теці профілю ще не існує.',
  BATTLEYE_PATH_NOT_DIRECTORY: 'Шлях BattlEye існує в теці профілю, але не є текою.',
  BATTLEYE_DIR_NOT_WRITABLE: 'Служба Aegis не може записувати в теку BattlEye.',
  MPMISSIONS_DIR_MISSING: 'У теці встановлення не знайдено теки mpmissions.',
  MPMISSIONS_PATH_NOT_DIRECTORY: 'Шлях mpmissions у теці встановлення не є текою.',
  MISSION_PATH_NOT_RELATIVE:
    'Шлях місії має бути відносним до теки встановлення (наприклад, mpmissions\\dayzOffline.chernarusplus).',
  MISSION_DIR_MISSING: 'Указана тека місії не існує у файловій системі хоста.',
  MISSION_PATH_NOT_DIRECTORY: 'Указаний шлях місії вказує на файл, а не на теку.',
  MISSION_SYMLINK_ESCAPE: 'Шлях місії веде за межі дозволеної теки встановлення DayZ.',
  MISSION_INIT_SCRIPT_MISSING: 'У теці місії немає обов’язкового скрипту init.c.',
  MISSION_ECONOMY_DB_MISSING: 'У теці місії немає підтеки db/ для Central Economy.',
};
