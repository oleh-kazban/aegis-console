// Ukrainian strings for the operators area. Terms: docs-internal/product/translations.md section 5.
export const operatorsUkUA = {
  view: {
    title: 'Оператори консолі',
    subtitle: 'Облікові записи, які можуть входити в цю консоль.',
  },
  create: 'Створити адміністратора',
  columns: {
    username: 'Ім’я користувача',
    role: 'Роль',
    status: 'Стан',
    created: 'Створено',
    lastSignIn: 'Останній вхід',
    actions: 'Дії',
  },
  never: 'Ніколи',
  status: {
    active: 'Активний',
    disabled: 'Вимкнений',
    temporary: 'Тимчасовий пароль',
  },
  actionsFor: 'Дії для {{username}}',
  menu: {
    sessions: 'Сеанси',
    disable: 'Вимкнути',
    enable: 'Увімкнути',
    resetPassword: 'Скинути пароль',
    revokeSessions: 'Завершити всі сеанси',
    delete: 'Видалити',
  },
  empty: 'Адміністраторів ще немає. Створіть обліковий запис, щоб дати комусь власний вхід.',
  loadFailed: 'Не вдалося завантажити операторів',
  retry: 'Спробувати ще раз',
  actionFailed: 'Не вдалося виконати дію',
  createModal: {
    title: 'Створити адміністратора',
    description: 'Aegis створить тимчасовий пароль. Його буде показано один раз.',
    usernameLabel: 'Ім’я користувача',
    submit: 'Створити',
    failed: 'Не вдалося створити обліковий запис',
  },
  password: {
    title: 'Тимчасовий пароль для {{username}}',
    warning:
      'Скопіюйте його зараз і передайте користувачу. Після закриття вікна побачити його знову не можна.',
    label: 'Тимчасовий пароль',
    copyFailed: 'Не вдалося скопіювати. Виділіть пароль і скопіюйте його вручну.',
    done: 'Готово',
  },
  sessions: {
    title: 'Сеанси {{username}}',
    loadFailed: 'Не вдалося завантажити сеанси',
  },
  confirm: {
    disable: {
      title: 'Вимкнути {{username}}?',
      description:
        'Сеанси буде завершено. Вхід буде неможливий, доки ви не увімкнете обліковий запис.',
      confirm: 'Вимкнути',
    },
    reset: {
      title: 'Скинути пароль {{username}}?',
      description:
        'Поточний пароль перестане діяти, а сеанси буде завершено. Користувач отримає тимчасовий пароль і має встановити новий.',
      staysDisabled: 'Обліковий запис залишиться вимкненим.',
      confirm: 'Скинути пароль',
    },
    revoke: {
      title: 'Завершити всі сеанси {{username}}?',
      description: 'Сеанси буде завершено на всіх пристроях. Пароль не зміниться.',
      confirm: 'Завершити всі сеанси',
    },
    delete: {
      title: 'Видалити {{username}}?',
      description: 'Сеанси буде завершено, а обліковий запис видалено. Цю дію не можна скасувати.',
      confirm: 'Видалити',
    },
  },
};
