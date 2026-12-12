// Ukrainian strings for the players page (DSM-00195).
export const playersUkUA = {
  title: 'Гравці',
  subtitle: 'Гравці, підключені до <server>{{serverName}}</server>.',
  searchLabel: 'Пошук гравців',
  searchPlaceholder: 'Пошук за іменем або GUID…',
  count: 'Підключено гравців: {{count}}',
  updated: 'Оновлено: {{time}}',
  tableLabel: 'Підключені гравці',
  columns: { name: 'Ім’я', guid: 'GUID', ip: 'IP-адреса', ping: 'Пінг (мс)' },
  lobby: 'Лобі',
  noValue: 'Немає даних',
  empty: {
    title: 'Немає підключених гравців',
    description: 'Гравці з’являться тут, коли приєднаються до сервера.',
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
    'not-running': {
      title: 'Сервер не запущено',
      starting: 'Сервер запускається',
      description: 'Список гравців доступний, поки сервер працює.',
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
      description: 'Aegis не зміг прочитати список гравців, тому гравців не показано.',
    },
  },
};
