// Ukrainian success toasts (R13 part C). Terms: docs-internal/product/translations.md section 5.
export const notificationsUkUA = {
  CONNECTION_RESTORED: {
    title: 'З’єднання відновлено',
    description: 'Сервер Aegis знову доступний.',
  },
  SERVER_CREATED: {
    title: 'Сервер створено',
    description: 'Сервер «{{name}}» успішно створено.',
  },
  SERVER_INSTALL_PATH_MISSING: {
    title: 'Теку встановлення не знайдено',
    description: 'Теки «{{path}}» ще не існує. Сервер збережено; підготуйте його пізніше.',
  },
  SERVER_EXECUTABLE_MISSING: {
    title: 'Файли сервера не знайдено',
    description:
      'У «{{path}}» ще немає виконуваного файлу сервера DayZ. Сервер збережено; установіть файли сервера пізніше.',
  },
  SERVER_UPDATED: {
    title: 'Налаштування збережено',
    description: 'Конфігурацію «{{name}}» успішно оновлено.',
  },
  SERVER_CONFIG_SAVED: {
    title: 'serverDZ.cfg збережено',
    description: 'serverDZ.cfg для «{{name}}» перевірено й записано на диск.',
  },
  SERVER_CONFIG_CREATED: {
    title: 'serverDZ.cfg створено',
    description: 'serverDZ.cfg для «{{name}}» створено із шаблону Aegis.',
  },
  SERVER_CONFIG_RESTORED: {
    title: 'Версію відновлено',
    description: 'Вибрану версію serverDZ.cfg для «{{name}}» записано на диск.',
  },
  SERVER_DELETED: {
    title: 'Сервер видалено',
    description: 'Сервер «{{name}}» видалено з Aegis.',
  },
  SERVER_START_REQUESTED: {
    title: 'Сервер запускається',
    description: '«{{name}}» запускається. Його стан оновлюється наживо.',
  },
  SERVER_STOP_REQUESTED: {
    title: 'Сервер зупиняється',
    description: '«{{name}}» зберігає світ і вимикається. Його стан оновлюється наживо.',
  },
  SERVER_STOP_SCHEDULED: {
    title: 'Зупинку заплановано',
    description: '«{{name}}» зупиниться о {{time}}. Гравців попереджено.',
  },
  SERVER_STOP_CANCELLED: {
    title: 'Заплановану зупинку скасовано',
    description: '«{{name}}» працює далі. Гравцям повідомлено.',
  },
  SERVER_RESTART_REQUESTED: {
    title: 'Сервер перезапускається',
    description:
      '«{{name}}» зберігає світ і запуститься знову, щойно зупиниться. Його стан оновлюється наживо.',
  },
  SERVER_RESTART_SCHEDULED: {
    title: 'Перезапуск заплановано',
    description: '«{{name}}» перезапуститься о {{time}}. Гравців попереджено.',
  },
  SERVER_RESTART_CANCELLED: {
    title: 'Запланований перезапуск скасовано',
    description: '«{{name}}» працює далі. Гравцям повідомлено.',
  },
  RESTART_SCHEDULE_ADDED: {
    title: 'Час перезапуску додано',
    description: 'Сервер перезапускатиметься щодня о {{time}}.',
  },
  RESTART_SCHEDULE_ENABLED: {
    title: 'Час перезапуску увімкнено',
    description: 'Щоденний перезапуск о {{time}} увімкнено.',
  },
  RESTART_SCHEDULE_DISABLED: {
    title: 'Час перезапуску вимкнено',
    description: 'Щоденний перезапуск о {{time}} вимкнено.',
  },
  RESTART_SCHEDULE_BACKUP_ENABLED: {
    title: 'Копію перед перезапуском увімкнено',
    description: 'Перезапуск о {{time}} тепер створює копію.',
  },
  RESTART_SCHEDULE_BACKUP_DISABLED: {
    title: 'Копію перед перезапуском вимкнено',
    description: 'Перезапуск о {{time}} не створює копію.',
  },
  RESTART_SCHEDULE_DELETED: {
    title: 'Час перезапуску видалено',
    description: 'Щоденний перезапуск о {{time}} видалено.',
  },
  PLAYER_MESSAGE_SENT: {
    title: 'Повідомлення надіслано',
    description: 'Повідомлення надіслано на сервер.',
  },
  PLAYER_KICKED: {
    title: 'Гравця вигнано',
    description: 'Гравця {{name}} вигнано з сервера.',
  },
  PLAYER_BANNED: {
    title: 'Гравця заблоковано',
    description: 'Гравця {{name}} заблоковано.',
  },
  BAN_SAVED_RELOADED: {
    title: 'Бан додано',
    description: '{{target}}: заблоковано. BattlEye перезавантажив бани.',
  },
  BAN_SAVED: {
    title: 'Бан збережено',
    description: '{{target}}: заблоковано. Бан збережено в bans.txt.',
  },
  BAN_SAVED_NOT_RELOADED: {
    title: 'Бан збережено без перезавантаження',
    description: '{{target}}: бан збережено, але запущений сервер не перезавантажив бани.',
  },
  BAN_LIFTED_RELOADED: {
    title: 'Бан знято',
    description: 'Бан знято. BattlEye перезавантажив бани.',
  },
  BAN_LIFTED: {
    title: 'Бан знято',
    description: 'Бан знято. Зміну збережено в bans.txt.',
  },
  BAN_LIFTED_NOT_RELOADED: {
    title: 'Зняття збережено без перезавантаження',
    description: 'Зняття бану збережено, але запущений сервер не перезавантажив бани.',
  },
  WHITELIST_ADDED: {
    title: 'Додано в білий список',
    description: 'Гравця додано до whitelist.txt.',
  },
  WHITELIST_BULK_ADDED: {
    title: 'Додано в білий список',
    description: 'Додано записів до whitelist.txt: {{added}}. Уже у списку: {{skipped}}.',
  },
  WHITELIST_REMOVED: {
    title: 'Видалено з білого списку',
    description: 'Запис видалено з whitelist.txt.',
  },
  SERVER_FORCE_STOPPED: {
    title: 'Сервер примусово зупинено',
    description: 'Процес «{{name}}» завершено. Прогрес після останнього збереження втрачено.',
  },
  STEAM_SETTINGS_UPDATED: {
    title: 'Налаштування Steam збережено',
    description: 'Конфігурацію й шляхи Steam успішно оновлено.',
  },
  STEAM_SESSION_CLEARED: {
    title: 'Токени сеансу очищено',
    description: 'Збережені облікові дані SteamCMD (SSFN і VDF) видалено.',
  },
  STEAM_AUTH_SUCCESS: {
    title: 'Обліковий запис Steam підтверджено',
    description: 'Обліковий запис Steam успішно автентифіковано.',
  },
  STEAM_CHALLENGE_SUBMITTED: {
    title: 'Код підтвердження надіслано',
    description: 'Код підтвердження Steam Guard надіслано до SteamCMD.',
  },
  STEAM_CHALLENGE_ABORTED: {
    title: 'Підтвердження скасовано',
    description: 'Підтвердження автентифікації Steam Guard скасовано.',
  },
  STEAM_DIAGNOSTICS_COMPLETED: {
    title: 'Діагностику завершено',
    description: 'Діагностику з’єднання й шляхів Steam завершено.',
  },
  MOD_ADDED: {
    title: 'Мод додано',
    description: '«{{name}}» додано до списку модів сервера.',
  },
  MODS_BATCH_ADDED: {
    title: 'Моди імпортовано',
    description_one: 'Додано {{count}} мод на сервер (пропущено: {{skippedCount}}).',
    description_few: 'Додано {{count}} моди на сервер (пропущено: {{skippedCount}}).',
    description_many: 'Додано {{count}} модів на сервер (пропущено: {{skippedCount}}).',
    description_other: 'Додано {{count}} мода на сервер (пропущено: {{skippedCount}}).',
  },
  MODS_PRESET_REPLACED: {
    title: 'Моди зі Steam Workshop замінено',
    description:
      'Моди зі Steam Workshop замінено: $t(notifications.MODS_PRESET_REPLACED.added, {"count": {{addedCount}} }), $t(notifications.MODS_PRESET_REPLACED.kept, {"count": {{keptCount}} }), $t(notifications.MODS_PRESET_REPLACED.removed, {"count": {{removedCount}} }).',
    added_one: 'додано {{count}} мод',
    added_few: 'додано {{count}} моди',
    added_many: 'додано {{count}} модів',
    added_other: 'додано {{count}} мода',
    kept_one: 'залишено {{count}} мод',
    kept_few: 'залишено {{count}} моди',
    kept_many: 'залишено {{count}} модів',
    kept_other: 'залишено {{count}} мода',
    removed_one: 'прибрано {{count}} мод',
    removed_few: 'прибрано {{count}} моди',
    removed_many: 'прибрано {{count}} модів',
    removed_other: 'прибрано {{count}} мода',
  },
  MOD_UPDATED: {
    title: 'Мод оновлено',
    description: 'Конфігурацію «{{name}}» збережено.',
  },
  MOD_DELETED: {
    title: 'Мод прибрано',
    description: '«{{name}}» прибрано зі списку модів сервера.',
  },
  MODS_REORDERED: {
    title: 'Порядок завантаження збережено',
    description: 'Порядок завантаження модів оновлено.',
  },
  MOD_UPDATES_CHECKED: {
    title: 'Перевірку оновлень завершено',
    description_one: 'Метадані Steam Workshop перевірено. Доступне {{count}} оновлення.',
    description_few: 'Метадані Steam Workshop перевірено. Доступні {{count}} оновлення.',
    description_many: 'Метадані Steam Workshop перевірено. Доступно {{count}} оновлень.',
    description_other: 'Метадані Steam Workshop перевірено. Доступно {{count}} оновлення.',
  },
  MOD_MARKED_SYNCED: {
    title: 'Позначено як синхронізований',
    description: '«{{name}}» тепер позначено як актуальний.',
  },
  MOD_ENABLED: {
    title: 'Мод увімкнено',
    description: '«{{name}}» тепер увімкнено для запуску сервера.',
  },
  MOD_DISABLED: {
    title: 'Мод вимкнено',
    description: '«{{name}}» вимкнено.',
  },
  MOD_PRESET_EXPORTED: {
    title: 'Пресет експортовано',
    description_one: 'Експортовано {{count}} мод у {{filename}}.',
    description_few: 'Експортовано {{count}} моди у {{filename}}.',
    description_many: 'Експортовано {{count}} модів у {{filename}}.',
    description_other: 'Експортовано {{count}} мода у {{filename}}.',
  },
  PROFILE_UPDATED: {
    title: 'Профіль оновлено',
    description: 'Ваші дані й регіональні налаштування збережено.',
  },
  ROOT_ACCOUNT_CREATED: {
    title: 'Обліковий запис root створено',
    description: 'Ви увійшли як root.',
  },
  PASSWORD_ROTATED: {
    title: 'Пароль змінено',
    description: 'Ваш пароль оновлено, а всі інші активні сеанси завершено.',
  },
  OPERATOR_CREATED: {
    title: 'Адміністратора створено',
    description: '{{username}} може увійти з тимчасовим паролем.',
  },
  OPERATOR_DISABLED: {
    title: 'Обліковий запис вимкнено',
    description: '{{username}} більше не може входити.',
  },
  OPERATOR_ENABLED: {
    title: 'Обліковий запис увімкнено',
    description: '{{username}} знову може входити.',
  },
  OPERATOR_PASSWORD_RESET: {
    title: 'Пароль скинуто',
    description: '{{username}} має встановити новий пароль під час наступного входу.',
  },
  OPERATOR_SESSIONS_REVOKED: {
    title: 'Сеанси завершено',
    description: '{{username}} вийшов із системи на всіх пристроях.',
  },
  OPERATOR_DELETED: {
    title: 'Обліковий запис видалено',
    description: '{{username}} видалено.',
  },
  SESSION_REVOKED: {
    title: 'Сеанс завершено',
    description: 'Сеанс пристрою відкликано.',
  },
  OTHER_SESSIONS_REVOKED: {
    title: 'Сеанси завершено',
    description_one: 'Завершено {{count}} інший сеанс.',
    description_few: 'Завершено {{count}} інші сеанси.',
    description_many: 'Завершено {{count}} інших сеансів.',
    description_other: 'Завершено {{count}} іншого сеансу.',
  },
  BACKUP_STARTED: {
    title: 'Резервне копіювання почалося',
    description: 'Сервер не можна запустити чи змінити, доки копіювання не завершиться.',
  },
  BACKUP_CANCELLED: {
    title: 'Копіювання скасовано',
    description: 'Незавершений архів видаляється.',
  },
  RESTORE_STARTED: {
    title: 'Відновлення почалося',
    description: 'Сервер не можна запустити чи змінити до завершення.',
  },
  WIPE_STARTED: {
    title: 'Очищення почалося',
    description: 'Сервер не можна запустити чи змінити до завершення.',
  },
  RESTORE_CANCELLED: {
    title: 'Відновлення скасовано',
    description: 'Файли сервера не змінено.',
  },
  WIPE_CANCELLED: {
    title: 'Очищення скасовано',
    description: 'Нічого не видалено.',
  },
  BACKUPS_DELETED: {
    title: 'Копії видалено',
    description_one: 'Видалено {{count}} копію.',
    description_few: 'Видалено {{count}} копії.',
    description_many: 'Видалено {{count}} копій.',
    description_other: 'Видалено {{count}} копії.',
  },
  BACKUP_RETENTION_SAVED: {
    title: 'Налаштування очищення збережено',
    description: 'Воно застосується після наступної успішної копії.',
  },
  CURRENT_SESSION_REVOKED: {
    title: 'Ви вийшли',
    description: 'Ваш поточний сеанс завершено.',
  },
  LOG_ALERTS_CLEARED: {
    title: 'Сповіщення очищено',
    description: 'Сповіщення журналів очищено.',
  },
  MODULE_STATE_SAVED: {
    title: 'Модуль оновлено',
    description: '{{name}}: вибрано режим «{{state}}».',
  },
};
