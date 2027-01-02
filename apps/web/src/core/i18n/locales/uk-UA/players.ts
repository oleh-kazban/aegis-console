// Ukrainian strings for the players page (DSM-00195).
export const playersUkUA = {
  title: 'Гравці',
  subtitle:
    'Гравці <server>{{serverName}}</server>: онлайн, офлайн, заблоковані та з білого списку.',
  searchLabel: 'Пошук гравців',
  searchPlaceholder: 'Пошук за іменем, ID, IP, причиною або приміткою…',
  count: 'Підключено гравців: {{count}}',
  updated: 'Оновлено: {{time}}',
  tableLabel: 'Гравці',
  addBan: 'Додати бан',
  sendMessage: 'Надіслати повідомлення',
  addToWhitelist: 'Додати в білий список',
  columns: {
    nickname: 'Нікнейм',
    status: 'Статус',
    lastSeen: 'Востаннє в мережі',
    ban: 'Бан',
    whitelist: 'Білий список',
    steam64: 'ID Steam64',
    uid: 'UID Bohemia',
    guid: 'BattlEye GUID',
    ip: 'IP-адреса',
    ping: 'Пінг (мс)',
    rconId: 'RCON ID',
    actions: 'Дії',
  },
  status: {
    online: 'Онлайн',
    offline: 'Офлайн',
    neverSeen: 'Не бачили',
    now: 'Зараз',
    never: 'Ніколи',
  },
  filters: {
    label: 'Фільтр гравців за статусом',
    all: 'Усі',
    online: 'Онлайн',
    offline: 'Офлайн',
    banned: 'Заблоковані',
    whitelisted: 'Білий список',
  },
  ban: {
    permanent: 'Назавжди',
    timeLeft: 'Залишилося {{time}}',
    ip: 'IP {{address}}',
    guid: 'GUID {{id}}',
    none: 'Не заблоковано',
    unknown: 'Невідомо',
  },
  lift: {
    description: 'Видалити {{target}} з bans.txt, щоб гравець {{name}} знову міг підключатися.',
  },
  actions: {
    removeFromWhitelist: 'Видалити з білого списку',
    liftBan: 'Зняти бан',
    menuLabel: 'Дії для {{name}}',
    addToWhitelist: 'Додати в білий список',
    kick: 'Вигнати гравця',
    ban: 'Заблокувати гравця',
  },
  kickModal: {
    title: 'Вигнати {{name}}',
    description:
      'Негайно відключити гравця від сервера. Він зможе підключитися знову, якщо не заблокований.',
    reasonLabel: 'Причина (необов’язково)',
    reasonPlaceholder: 'Напр., AFK у безпечній зоні',
    confirm: 'Вигнати гравця',
  },
  banModal: {
    title: 'Заблокувати {{name}}',
    description: 'Відключити гравця й заборонити повторне підключення через BattlEye.',
    offlineDescription:
      'Додати BattlEye GUID гравця {{name}} до bans.txt, щоб заборонити повторне підключення. Якщо сервер працює, Aegis перезавантажить бани через RCON.',
    durationLabel: 'Тривалість',
    durations: {
      '60': '1 година',
      '1440': '1 день',
      '10080': '7 днів',
      '0': 'Назавжди',
    },
    reasonLabel: 'Причина (необов’язково)',
    reasonPlaceholder: 'Напр., Чітерство або порушення правил',
    confirm: 'Заблокувати гравця',
  },
  messageModal: {
    title: 'Повідомлення гравцям',
    description: 'Його отримають усі на сервері. Один рядок, до 120 символів.',
    label: 'Повідомлення',
    placeholder: 'Напр., подія на аеродромі за 10 хвилин',
    confirm: 'Надіслати',
    notRunning: 'Сервер не запущено.',
    noRcon:
      'Немає придатного пароля RCON. Задайте його в налаштуваннях сервера, коли сервер зупинено.',
    loginFailed: 'BattlEye відхилив пароль RCON. Повідомлення не надіслано.',
    unreachable:
      'BattlEye RCON не відповів. Повідомлення могло дійти, тому повторне надсилання може показати його двічі.',
  },
  bans: {
    loadError: {
      title: 'Не вдалося завантажити список банів',
      description: 'Aegis не зміг прочитати файл BattlEye bans.txt для цього сервера.',
    },
    addModal: {
      title: 'Додати бан',
      description:
        'Записати блокування BattlEye GUID або IPv4 у bans.txt. Якщо сервер працює, Aegis перезавантажить бани через RCON.',
      targetLabel: 'BattlEye GUID або IPv4-адреса',
      targetPlaceholder: '32-символьний hex GUID або 203.0.113.10',
      confirm: 'Додати бан',
    },
    liftConfirm: {
      title: 'Зняти блокування?',
      description: 'Видалити {{target}} з bans.txt, щоб гравець знову зміг підключатися.',
      confirm: 'Зняти бан',
    },
  },
  whitelist: {
    listed: 'У списку',
    unknown: 'Невідомо',
    none: 'Немає у списку',
    uid: 'UID {{id}}',
    disabledNotice: {
      title: 'Білий список вимкнено в serverDZ.cfg',
      description:
        'Установіть enableWhitelist = 1 у serverDZ.cfg, щоб DayZ перевіряв whitelist.txt під час підключення гравців.',
    },
    loadError: {
      title: 'Не вдалося завантажити білий список',
      description: 'Aegis не зміг прочитати файл whitelist.txt для цього сервера.',
    },
    addModal: {
      title: 'Додати в білий список',
      description:
        'Додайте записи Steam64 або 44-символьні Bohemia UID у whitelist.txt. Наявні коментарі зберігаються.',
      onlineHint: 'Aegis ще не має Steam64 чи Bohemia UID гравця {{name}}. Вставте його нижче.',
      modeLabel: 'Режим додавання',
      modeSingle: 'Один запис',
      modeBulk: 'Масове додавання',
      idLabel: 'Steam64 або Bohemia UID',
      idPlaceholder: '76561198012345678 або 44-символьний Bohemia UID',
      commentLabel: 'Примітка (необов’язковий коментар //)',
      commentPlaceholder: 'Напр., Лідер загону / VIP',
      bulkLabel: 'По одному запису на рядок (ID // необов’язкова примітка)',
      bulkPlaceholder: '76561198012345678 // Олена\n76561198087654321 // Андрій',
      bulkEmptyError: 'Введіть принаймні один коректний Steam64 або Bohemia UID.',
      bulkInvalidError: 'Нерозпізнаний ID гравця в рядку: {{sample}}',
      confirm: 'Додати в білий список',
      allSkipped: 'Усі вставлені записи вже є в білому списку.',
    },
    removeConfirm: {
      title: 'Видалити з білого списку?',
      description:
        'Видалити {{name}} з whitelist.txt? Буде видалено всі записи Steam64 і Bohemia UID цього гравця.',
      confirm: 'Видалити',
    },
  },
  validation: {
    message:
      'Введіть 1–120 символів без табуляції, інших керівних символів і символів напрямку тексту.',
    banTarget: 'Введіть 32-символьний BattlEye GUID або IPv4-адресу.',
    reason: 'Введіть один рядок латиницею, цифрами та розділовими знаками.',
    playerId: 'Введіть 17-значний Steam64 або 44-символьний Bohemia UID.',
    comment: 'Примітка має бути одним рядком до 120 символів.',
    bulkTooMany: 'Вставте не більше 200 рядків.',
  },
  errors: {
    message: 'Не вдалося надіслати повідомлення',
    kick: 'Не вдалося вигнати гравця',
    ban: 'Не вдалося додати бан',
    lift: 'Не вдалося зняти бан',
    whitelistAdd: 'Не вдалося додати в білий список',
    whitelistRemove: 'Не вдалося видалити з білого списку',
  },
  lobby: 'Лобі',
  noValue: 'Немає даних',
  empty: {
    all: {
      title: 'Гравців ще немає',
      description:
        'Гравці з’являться після приєднання до сервера. Також можна додати бан або запис білого списку.',
    },
    online: {
      title: 'Немає гравців онлайн',
      description: 'Гравці відображаються тут, поки підключені.',
    },
    offline: {
      title: 'Немає гравців офлайн',
      description: 'Тут відображаються гравці, які вже вийшли.',
    },
    banned: {
      title: 'Немає заблокованих',
      description: 'Натисніть «Додати бан», щоб заблокувати BattlEye GUID або IPv4-адресу.',
    },
    whitelisted: {
      title: 'Білий список порожній',
      description: 'Натисніть «Додати в білий список», щоб додати Steam64 або Bohemia UID.',
    },
    bansUnknown: {
      title: 'Стан банів невідомий',
      description: 'Aegis не зміг прочитати bans.txt.',
    },
    whitelistUnknown: {
      title: 'Стан білого списку невідомий',
      description: 'Aegis не зміг прочитати whitelist.txt.',
    },
    liveUnknown: {
      title: 'Поточний стан невідомий',
      description: 'Aegis не може визначити, хто зараз онлайн.',
    },
  },
  noMatch: {
    title: 'Відповідних гравців немає',
    description: 'Змініть або очистьте пошуковий запит.',
  },
  openSettings: 'Відкрити налаштування сервера',
  stale: {
    title: 'Список гравців не оновлено',
    description: 'Показано гравців станом на {{time}}. Aegis спробує ще раз.',
  },
  loadError: {
    title: 'Не вдалося завантажити список гравців',
    description: 'Aegis не повернув список. Спроба повториться, або натисніть «Оновити».',
  },
  serversError: 'Не вдалося завантажити сервери',
  unavailable: {
    storedOnly: 'Поточний стан невідомий. Показано збережених гравців, бани та білий список.',
    'not-running': {
      title: 'Сервер не запущено',
      starting: 'Сервер запускається',
    },
    'not-configured': {
      title: 'Пароль RCON не задано',
      description:
        'Зупиніть сервер, задайте пароль BattlEye RCON у налаштуваннях сервера й запустіть його.',
    },
    'secret-unavailable': {
      title: 'Не вдається прочитати збережений пароль RCON',
      description: 'Зупиніть сервер, введіть пароль у налаштуваннях ще раз і запустіть його.',
    },
    'login-failed': {
      title: 'BattlEye відхилив пароль RCON',
      description:
        'Перезапустіть сервер, щоб він використав збережений пароль. Якщо це не допоможе, задайте пароль ще раз у налаштуваннях сервера.',
    },
    unreachable: {
      title: 'BattlEye RCON недоступний',
      description:
        'Перевірте порт і IP прив’язки RCON у налаштуваннях сервера. Aegis спробує ще раз.',
    },
    timeout: {
      title: 'BattlEye RCON не відповідає',
      description:
        'Перевірте порт і IP прив’язки RCON у налаштуваннях сервера. Також можливо, що сервер ще завантажується. Aegis спробує ще раз.',
    },
    'bad-response': {
      title: 'Неочікувана відповідь RCON',
      description: 'Aegis не зміг прочитати список гравців.',
    },
  },
};
