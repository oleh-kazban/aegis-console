// Ukrainian API error toasts (R13 part C). Terms: docs-internal/product/translations.md section 5.
export const errorsUkUA = {
  AUTH_INVALID_CREDENTIALS: {
    title: 'Не вдалося увійти',
    description: 'Неправильне ім’я користувача або пароль. Перевірте дані й спробуйте ще раз.',
  },
  AUTH_TOKEN_MISSING_OR_INVALID: {
    title: 'Сеанс завершився',
    description: 'Ваш сеанс відсутній або недійсний. Увійдіть ще раз.',
  },
  AUTH_SSE_TICKET_INVALID: {
    title: 'Оновлення наживо недоступні',
    description: 'З’єднання для оновлень наживо відхилено. Воно відновиться автоматично.',
  },
  AUTH_TOKEN_TYPE_INVALID: {
    title: 'Недійсний токен авторизації',
    description: 'Тип наданого токена не підходить для цієї дії.',
  },
  AUTH_REFRESH_TOKEN_INVALID: {
    title: 'Сеанс завершився',
    description: 'Ваш сеанс завершився. Увійдіть ще раз.',
  },
  AUTH_USER_NOT_FOUND: {
    title: 'Обліковий запис не знайдено',
    description: 'Не вдалося знайти обліковий запис користувача, який увійшов.',
  },
  AUTH_FORBIDDEN_ADMIN_REQUIRED: {
    title: 'Доступ заборонено',
    description: 'Для цієї дії потрібні права адміністратора.',
  },
  AUTH_FORBIDDEN_ROOT_REQUIRED: {
    title: 'Доступ заборонено',
    description: 'Цю дію може виконати лише обліковий запис root.',
  },
  AUTH_SETUP_ALREADY_COMPLETE: {
    title: 'Налаштування вже завершено',
    description: 'Увійдіть у свій обліковий запис, щоб продовжити.',
  },
  AUTH_SETUP_SESSION_EXPIRED: {
    title: 'Сеанс налаштування завершився',
    description: 'Перезапустіть Aegis, щоб створити нові дані для налаштування.',
  },
  AUTH_USERNAME_TAKEN: {
    title: 'Ім’я користувача вже зайняте',
    description: 'Виберіть інше ім’я користувача.',
  },
  AUTH_TOO_MANY_ATTEMPTS: {
    title: 'Забагато спроб входу',
    description: 'Забагато невдалих спроб. Спробуйте ще раз через {{retryAfterSeconds}} с.',
  },
  AUTH_EMAIL_TAKEN: {
    title: 'Ця електронна пошта вже використовується',
    description: 'Укажіть іншу адресу електронної пошти.',
  },
  AUTH_PASSWORD_CHANGE_REQUIRED: {
    title: 'Потрібно змінити пароль',
    description: 'Щоб продовжити, установіть власний пароль.',
  },
  AUTH_PASSWORD_UNCHANGED: {
    title: 'Пароль не змінено',
    description: 'Новий пароль має відрізнятися від тимчасового.',
  },
  OPERATOR_NOT_FOUND: {
    title: 'Обліковий запис не знайдено',
    description: 'Цього облікового запису вже немає.',
  },
  OPERATOR_ROOT_PROTECTED: {
    title: 'Обліковий запис root захищено',
    description: 'Цю дію не можна застосувати до root.',
  },
  AUTH_RATE_LIMIT_EXCEEDED: {
    title: 'Забагато запитів',
    description: 'Виявлено забагато спроб. Зачекайте трохи, перш ніж спробувати знову.',
  },
  AUTH_PASSWORD_MISMATCH: {
    title: 'Пароль не збігається',
    description: 'Поточний пароль указано неправильно.',
  },
  AUTH_SESSION_INVALID: {
    title: 'Сеанс недійсний',
    description: 'Ваш сеанс недійсний або завершився. Увійдіть ще раз.',
  },
  AUTH_SESSION_EXPIRED: {
    title: 'Сеанс завершився',
    description: 'Ваш сеанс завершився або його відкликано. Увійдіть ще раз.',
  },
  AUTH_SESSION_NOT_FOUND: {
    title: 'Сеанс не знайдено',
    description: 'Потрібний сеанс не знайдено, або його вже завершено.',
  },
  VALIDATION_FAILED: {
    title: 'Помилка перевірки',
    description: 'Перевірте введені значення й спробуйте ще раз.',
  },
  SERVER_NOT_FOUND: {
    title: 'Сервер не знайдено',
    description: 'Не вдалося знайти сервер з ID «{{id}}».',
  },
  SERVER_NAME_CONFLICT: {
    title: 'Назва сервера вже зайнята',
    description: 'Сервер з назвою «{{name}}» уже існує. Виберіть унікальну назву.',
  },
  SERVER_PORT_COLLISION: {
    title: 'Конфлікт портів',
    description: 'Порт {{port}} уже використовує сервер «{{occupiedBy}}».',
  },
  SERVER_PORTS_NOT_DISTINCT: {
    title: 'Порти сервера повторюються',
    description: 'Ігровий порт, порт запитів і порт RCON мають бути різними.',
  },
  SERVER_RUNNING_CONFIG_LOCKED: {
    title: 'Конфігурацію заблоковано',
    description:
      'Не можна змінювати конфігурацію сервера, порти, облікові дані чи шляхи до файлів, поки «{{name}}» має стан «{{status}}».',
  },
  SERVER_SHARED_MODS_LOCKED: {
    title: 'Спільні моди заблоковано',
    description:
      'Моди спільні для серверів. Спершу зупиніть усі активні сервери, які використовують ті самі моди: {{name}}.',
  },
  SERVER_RUNNING_DELETE_LOCKED: {
    title: 'Видалення заблоковано',
    description:
      'Не можна видалити «{{name}}», поки він має стан «{{status}}». Спершу зупиніть сервер.',
  },
  STEAMCMD_START_FAILED: {
    title: 'Не вдалося запустити SteamCMD',
    description:
      'Система не змогла запустити програму SteamCMD. Перевірте шлях до SteamCMD у параметрах Steam або встановіть його знову.',
  },
  INVALID_STEAMCMD_PATH: {
    title: 'Неправильний шлях до SteamCMD',
    description: 'Указаний виконуваний файл SteamCMD не існує або не має прав на виконання.',
  },
  STORAGE_PATH_NOT_WRITABLE: {
    title: 'Шлях недоступний для запису',
    description: 'Указаний шлях недоступний для запису або його не вдається створити.',
  },
  STORAGE_PATH_INVALID: {
    title: 'Неправильний шлях сховища',
    description: 'Указаний шлях сховища неправильний або містить заборонені переходи між теками.',
  },
  INSUFFICIENT_STORAGE_SPACE: {
    title: 'Недостатньо місця на диску',
    description: 'На цільовому томі менше місця, ніж мінімально потрібно.',
  },
  STEAM_USERNAME_REQUIRED: {
    title: 'Потрібне ім’я користувача',
    description: 'У режимі окремого облікового запису потрібно вказати ім’я користувача Steam.',
  },
  VAULT_ENCRYPTION_FAILED: {
    title: 'Не вдалося зашифрувати',
    description: 'Не вдалося зашифрувати облікові дані ключем сховища Aegis.',
  },
  VAULT_KEY_UNAVAILABLE: {
    title: 'Ключ сховища недоступний',
    description: 'Головний ключ шифрування сховища недоступний або не пройшов перевірку.',
  },
  SESSION_CLEAR_FAILED: {
    title: 'Не вдалося очистити сеанс',
    description:
      'Не вдалося видалити збережені токени сеансу через блокування файлу або брак прав доступу.',
  },
  STEAM_PASSWORD_REJECTED: {
    title: 'Steam відхилив пароль',
    description: 'Steam не прийняв збережений пароль. Оновіть пароль і увійдіть ще раз.',
  },
  STEAM_LOGIN_FAILED: {
    title: 'Не вдалося увійти в Steam',
    description: 'Steam відхилив вхід. Причина: {{reason}}',
  },
  CHALLENGE_NOT_FOUND_OR_EXPIRED: {
    title: 'Час підтвердження минув',
    description: 'Сеанс підтвердження Steam Guard не знайдено, або його час минув.',
  },
  CHALLENGE_PROCESS_INVALID: {
    title: 'Процес SteamCMD неактивний',
    description: 'Процес SteamCMD завершився або не може отримати введення.',
  },
  TASK_CONCURRENCY_CONFLICT: {
    title: 'Конфлікт завдань',
    description: 'Зараз уже виконується інша операція SteamCMD або діагностика.',
  },
  INTERNAL_SERVER_ERROR: {
    title: 'Внутрішня помилка сервера',
    description: 'На сервері сталася неочікувана помилка. Спробуйте ще раз.',
  },
  MOD_NOT_FOUND: {
    title: 'Мод не знайдено',
    description: 'Потрібний мод не знайдено на цьому сервері.',
  },
  MOD_ALREADY_INSTALLED: {
    title: 'Мод уже встановлено',
    description: 'Мод «{{identifier}}» уже налаштовано на цьому сервері.',
  },
  MOD_REORDER_INVALID: {
    title: 'Неправильний порядок завантаження',
    description: 'Надісланий порядок завантаження модів не збігається з поточним списком модів.',
  },
  STEAM_WORKSHOP_INVALID_INPUT: {
    title: 'Неправильне значення Workshop',
    description:
      'Введіть числовий ID Workshop або правильне посилання Workshop на steamcommunity.com.',
  },
  STEAM_WORKSHOP_NOT_FOUND: {
    title: 'Елемент Workshop не знайдено',
    description: 'Елемент Steam Workshop «{{workshopId}}» не знайдено, або він приватний.',
  },
  STEAM_WORKSHOP_API_ERROR: {
    title: 'Steam Workshop недоступний',
    description: 'Не вдалося отримати метадані з API Steam Workshop. Спробуйте ще раз.',
  },
  STEAM_WEB_API_KEY_REQUIRED: {
    title: 'Потрібен ключ Steam Web API',
    description: 'Укажіть ключ Steam Web API у налаштуваннях Steam, щоб шукати в Workshop.',
  },
  CONFIG_PATH_INVALID: {
    title: 'Неправильний шлях конфігурації',
    description:
      'Один або кілька шляхів конфігурації не пройшли перевірку меж або вказують на символьне посилання.',
  },
  CONFIG_WRITE_FAILED: {
    title: 'Не вдалося записати конфігурацію',
    description:
      'Не вдалося атомарно записати файли конфігурації DayZ на диск. Перевірте права доступу до файлів.',
  },
  CONFIG_BACKUP_FAILED: {
    title: 'Не вдалося створити резервну копію',
    description:
      'Резервне копіювання перед зміною файлів конфігурації не вдалося. Файли на диску не змінено.',
  },
  CONFIG_RCON_PASSWORD_REQUIRED: {
    title: 'Потрібен пароль RCON',
    description: 'Укажіть пароль BattlEye RCON, перш ніж створювати файл BattlEye RCON.',
  },
  CONFIG_EDIT_LOCKED: {
    title: 'Конфігурацію редагують',
    description:
      'serverDZ.cfg зараз редагує {{holderName}}. Спробуйте ще раз, коли редагування завершиться.',
  },
  CONFIG_LOCK_NOT_HELD: {
    title: 'Блокування редагування втрачено',
    description:
      'Цей редактор більше не тримає блокування редагування serverDZ.cfg. Ваші зміни не записано.',
  },
  CONFIG_HASH_MISMATCH: {
    title: 'Файл змінено на диску',
    description:
      'serverDZ.cfg змінено після завантаження. Перезавантажте файл, перш ніж записувати знову.',
  },
  CONFIG_VALIDATION_FAILED: {
    title: 'Конфігурація неправильна',
    description:
      'Помилок, що блокують збереження: {{count}}. Рядок {{firstLine}}: {{firstMessage}}',
    description_one: '{{count}} помилка блокує збереження. Рядок {{firstLine}}: {{firstMessage}}',
    description_few: '{{count}} помилки блокують збереження. Рядок {{firstLine}}: {{firstMessage}}',
    description_many:
      '{{count}} помилок блокують збереження. Рядок {{firstLine}}: {{firstMessage}}',
    description_other:
      '{{count}} помилки блокують збереження. Рядок {{firstLine}}: {{firstMessage}}',
  },
  CONFIG_FILE_TOO_LARGE: {
    title: 'Конфігурація завелика',
    description: 'serverDZ.cfg не може перевищувати 64 КБ.',
  },
  CONFIG_FILE_EXISTS: {
    title: 'Конфігурація вже існує',
    description: 'serverDZ.cfg уже існує. Перезавантажте, щоб редагувати наявний файл.',
  },
  CONFIG_FILE_MISSING: {
    title: 'Конфігурації немає',
    description: 'serverDZ.cfg не існує. Спершу створіть його із шаблону.',
  },
  CONFIG_REVISION_NOT_FOUND: {
    title: 'Версію не знайдено',
    description: 'Вибраної версії serverDZ.cfg більше не існує.',
  },
  SERVER_CONFIG_EDIT_IN_PROGRESS: {
    title: 'Конфігурацію редагують',
    description:
      'serverDZ.cfg зараз редагує {{holderName}}. Зачекайте, доки редагування завершиться.',
  },
  SERVER_ALREADY_RUNNING: {
    title: 'Сервер уже працює',
    description: '«{{name}}» уже працює.',
  },
  SERVER_TRANSITION_IN_PROGRESS: {
    title: 'Сервер зайнятий',
    description: '«{{name}}» має стан «{{status}}». Зачекайте, доки це завершиться.',
  },
  SERVER_NOT_RUNNING: {
    title: 'Сервер не працює',
    description: '«{{name}}» не має запущеного процесу, який можна зупинити.',
  },
  SERVER_LAUNCH_NOT_READY: {
    title: 'Не вдається запустити сервер',
    description: '{{reason}}',
  },
  SERVER_START_FAILED: {
    title: 'Не вдалося запустити сервер',
    description: '{{reason}}',
  },
  SERVER_STOP_FAILED: {
    title: 'Не вдалося зупинити сервер',
    description: '{{reason}}',
  },
  SERVER_LOG_FILE_INVALID: {
    title: 'Неправильний файл журналу',
    description: 'Потрібний файл журналу не є допустимим файлом журналу у теці профілю.',
  },
  SERVER_LOG_NOT_FOUND: {
    title: 'Файл журналу не знайдено',
    description: 'Файлу журналу «{{file}}» для «{{name}}» більше не існує.',
  },
  SERVER_LOG_SEARCH_REGEX_INVALID: {
    title: 'Некоректний регулярний вираз',
    description: 'Пошуковий шаблон не є коректним регулярним виразом.',
  },
  SERVER_LOG_STREAM_LIMIT: {
    title: 'Забагато потоків журналу',
    description: 'Відкрито забагато потоків журналу наживо. Закрийте один і повторіть спробу.',
  },
  SERVER_LOG_CLEANUP_IN_PROGRESS: {
    title: 'Очищення журналів уже триває',
    description: 'Для цього сервера вже виконується очищення або відновлення журналів.',
  },
  SERVER_LOG_ARCHIVE_INVALID: {
    title: 'Некоректний архів журналів',
    description: 'Назва або вміст архіву журналів недійсні.',
  },
  SERVER_LOG_ARCHIVE_NOT_FOUND: {
    title: 'Архів не знайдено',
    description: 'Запитаний архів журналів не знайдено на диску.',
  },
  STEAMCMD_INSTALL_FAILED: {
    title: 'Не вдалося встановити SteamCMD',
    description: '{{message}}',
  },
  STEAM_WORKSHOP_PATH_NOT_CONFIGURED: {
    title: 'Шлях Workshop не налаштовано',
    description:
      'Укажіть теку завантажень Workshop у налаштуваннях Steam перед завантаженням модів.',
  },
  SERVER_STOP_ALREADY_PENDING: {
    title: 'Зупинку вже заплановано',
    description: 'Для «{{name}}» уже заплановано зупинку. Скасуйте її, перш ніж планувати іншу.',
  },
  SERVER_STOP_NOT_PENDING: {
    title: 'Немає запланованої зупинки',
    description: '«{{name}}» не має запланованої зупинки, яку можна скасувати.',
  },
  SERVER_STEAMCMD_TASK_RUNNING: {
    title: 'Працює завдання SteamCMD',
    description:
      'Не можна запустити чи змінити «{{name}}», поки оновлення, завантаження або перевірка SteamCMD змінює його файли. Дочекайтеся завершення.',
  },
  SERVER_BACKUP_NOT_STOPPED: {
    title: 'Сервер працює',
    description:
      'Зупиніть «{{name}}» і кожен сервер зі спільними теками, перш ніж створювати копію, відновлювати чи очищати його.',
  },
  SERVER_BACKUP_IN_PROGRESS: {
    title: 'Триває резервне копіювання',
    description:
      'Не можна запустити чи змінити «{{name}}», поки триває резервне копіювання. Дочекайтеся завершення.',
  },
  MODULE_UNAVAILABLE: {
    title: 'Модуль недоступний',
    description: 'Цей модуль недоступний на цьому сервері.',
  },
  SERVER_BACKUP_UNSAFE_LINK: {
    title: 'Копіювання відхилено: небезпечне посилання',
    description: '«{{path}}» веде за межі папки встановлення.',
  },
  SERVER_BACKUP_NESTED_LINK: {
    title: 'Копіювання відхилено: посилання всередині теки',
    description:
      '«{{path}}» є посиланням. Теки місії та профілів не можна копіювати, доки в них є посилання. Замініть його звичайною текою чи файлом або видаліть.',
  },
  SERVER_BACKUP_TOO_LARGE: {
    title: 'Резервна копія завелика',
    description: 'Файли сервера не вміщуються в один архів резервної копії.',
  },
  SERVER_BACKUP_NO_SPACE: {
    title: 'Недостатньо місця на диску',
    description: 'Звільніть місце на диску з даними Aegis або на диску сервера і спробуйте ще раз.',
  },
  SERVER_BACKUP_FILE_UNREADABLE: {
    title: 'Помилка копіювання: файл не читається',
    description: 'Не вдається прочитати «{{path}}».',
  },
  SERVER_BACKUP_FILES_CHANGED: {
    title: 'Помилка копіювання: файли змінилися',
    description: '«{{path}}» змінився під час копіювання.',
  },
  SERVER_BACKUP_VERIFY_FAILED: {
    title: 'Копія не пройшла перевірку',
    description: 'Архів не збігся з файлами сервера, тому його видалено.',
  },
  SERVER_RESTORE_IN_PROGRESS: {
    title: 'Триває відновлення',
    description:
      'Не можна запустити чи змінити «{{name}}», поки триває відновлення. Дочекайтеся завершення.',
  },
  SERVER_WIPE_IN_PROGRESS: {
    title: 'Триває очищення',
    description:
      'Не можна запустити чи змінити «{{name}}», поки триває очищення. Дочекайтеся завершення.',
  },
  SERVER_SWAP_INCOMPLETE: {
    title: 'Файли сервера потребують відновлення',
    description:
      'Зміну файлів «{{name}}» не завершено, тому його не можна запустити чи змінити. Закрийте програми, що використовують його файли, і перезапустіть Aegis. Страхувальна копія: {{backup}}.',
  },
  SERVER_SWAP_FAILED: {
    title: 'Не вдалося змінити файли',
    description: 'Не вдалося замінити або видалити «{{path}}». Файли сервера залишилися як були.',
  },
  SERVER_BACKUP_NOT_FOUND: {
    title: 'Копію не знайдено',
    description: 'Можливо, її видалено. Оновіть список.',
  },
  SERVER_BACKUP_IN_USE: {
    title: 'Копія використовується',
    description:
      '«{{name}}» потрібна для поточної або незавершеної зміни файлів, тому її не видалено.',
  },
  SERVER_BACKUP_DAMAGED: {
    title: 'Копія пошкоджена',
    description:
      'Її не вдається прочитати або вона не збігається зі списком файлів. Файли сервера не змінено.',
  },
  SERVER_BACKUP_UNSUPPORTED_VERSION: {
    title: 'Непідтримуваний формат копії',
    description: 'Ця версія Aegis не може відновити з неї. Файли сервера не змінено.',
  },
  SERVER_BACKUP_FOREIGN: {
    title: 'Копія іншого сервера',
    description: 'Її не можна відновити тут. Файли сервера не змінено.',
  },
  SERVER_BACKUP_UNSAFE_PATH: {
    title: 'Відновлення відхилено: небезпечний шлях',
    description: 'У «{{path}}» не можна записувати. Файли сервера не змінено.',
  },
  SERVER_BACKUP_PROFILE_MISMATCH: {
    title: 'Інша тека профілів',
    description: 'Копія використовує іншу теку профілів, ніж цей сервер. Файли сервера не змінено.',
  },
  SERVER_WIPE_NOTHING: {
    title: 'Нічого очищати',
    description: 'У поточній місії немає теки сховища.',
  },
  SERVER_LINKED_FOLDER: {
    title: 'Очищення відхилено: тека-посилання',
    description: '«{{path}}» є посиланням на іншу теку. Нічого не видалено.',
  },
  SERVER_BACKUP_DELETE_FAILED: {
    title: 'Копію не видалено',
    description: 'Не вдалося видалити: {{name}}.',
  },
  SERVER_RCON_NOT_CONFIGURED: {
    title: 'RCON не налаштовано',
    description:
      '«{{name}}» не має пароля BattlEye RCON, тому його не можна безпечно зупинити. Задайте пароль у налаштуваннях сервера або зупиніть сервер примусово.',
  },
  SERVER_RCON_UNREACHABLE: {
    title: 'RCON недоступний',
    description:
      'Не вдалося під’єднатися до BattlEye RCON для «{{name}}» ({{reason}}). Нічого не зупинено; примусова зупинка досі доступна.',
  },
  SERVER_RCON_LOGIN_FAILED: {
    title: 'Не вдалося увійти в RCON',
    description:
      'BattlEye відхилив пароль RCON для «{{name}}». Нічого не зупинено; перевірте пароль RCON або зупиніть сервер примусово.',
  },
  RESTART_SCHEDULE_NOT_FOUND: {
    title: 'Розклад перезапуску не знайдено',
    description: 'Обраного розкладу перезапуску більше не існує.',
  },
  RESTART_SCHEDULE_TIME_CONFLICT: {
    title: 'Час перезапуску вже заплановано',
    description: 'Перезапуск о {{timeOfDay}} уже заплановано для «{{name}}».',
  },
  PLAYER_NOT_IN_SLOT: {
    title: 'Гравця вже немає',
    description: 'Нічого не надіслано. Гравець вийшов або слот зайняв інший.',
  },
  BAN_ALREADY_EXISTS: {
    title: 'Гравця вже заблоковано',
    description: 'Запис блокування для цього GUID або IP-адреси вже існує в bans.txt.',
  },
  BAN_NOT_FOUND: {
    title: 'Запис блокування не знайдено',
    description: 'Обраний запис блокування вже видалено або його більше не існує.',
  },
  WHITELIST_ENTRY_EXISTS: {
    title: 'Гравець уже в білому списку',
    description: 'Цей Steam64 або Bohemia UID уже є у файлі whitelist.txt.',
  },
  WHITELIST_ENTRY_NOT_FOUND: {
    title: 'Запис білого списку не знайдено',
    description: 'Обраний ідентифікатор гравця вже видалено з whitelist.txt.',
  },
};
