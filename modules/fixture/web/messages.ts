import { defineMessages } from '@aegis/module-api/web';

export const en = {
  overview: {
    title: 'Fixture overview',
    menu: 'Fixture overview',
    subtitle: 'A test page for the module entry points.',
    count_one: '{{count}} item',
    count_other: '{{count}} items',
    empty: 'No items yet',
    loading: 'Loading items',
    loadErrorTitle: 'Could not load items',
    loadErrorText: 'Check the connection and try again.',
    add: 'Add item',
    fail: 'Trigger error',
    retry: 'Try again',
  },
  form: {
    title: 'Fixture form',
    menu: 'Fixture form',
    subtitle: 'A test form for module errors.',
    name: 'Name',
    save: 'Save name',
  },
  extra: { title: 'Fixture extra', menu: 'Fixture extra', subtitle: 'A test page.' },
  details: { title: 'Fixture details', subtitle: 'A test page.' },
  errors: {
    FIXTURE_ACTION_FAILED: {
      title: 'Fixture action failed',
      description: 'The fixture action did not complete.',
    },
    FIXTURE_NAME_TAKEN: { title: 'Name already used', description: 'Choose another name.' },
  },
  notifications: {
    FIXTURE_ITEM_ADDED: {
      title: 'Item added',
      description_one: 'The list has {{count}} item.',
      description_other: 'The list has {{count}} items.',
    },
    FIXTURE_NAME_SAVED: { title: 'Name saved', description: '"{{name}}" is saved.' },
  },
};

export const uk = {
  overview: {
    title: 'Огляд тестового модуля',
    menu: 'Тестовий огляд',
    subtitle: 'Тестова сторінка для точок входу модулів.',
    count_one: '{{count}} елемент',
    count_few: '{{count}} елементи',
    count_many: '{{count}} елементів',
    count_other: '{{count}} елемента',
    empty: 'Елементів ще немає',
    loading: 'Завантаження елементів',
    loadErrorTitle: 'Не вдалося завантажити елементи',
    loadErrorText: "Перевірте з'єднання та спробуйте ще раз.",
    add: 'Додати елемент',
    fail: 'Викликати помилку',
    retry: 'Спробувати ще',
  },
  form: {
    title: 'Тестова форма',
    menu: 'Тестова форма',
    subtitle: 'Тестова форма для помилок модуля.',
    name: 'Назва',
    save: 'Зберегти назву',
  },
  extra: {
    title: 'Додаткова тестова сторінка',
    menu: 'Тест: додатково',
    subtitle: 'Тестова сторінка.',
  },
  details: { title: 'Подробиці тестового модуля', subtitle: 'Тестова сторінка.' },
  errors: {
    FIXTURE_ACTION_FAILED: {
      title: 'Помилка тестової дії',
      description: 'Тестову дію не виконано.',
    },
    FIXTURE_NAME_TAKEN: { title: 'Назва вже зайнята', description: 'Виберіть іншу назву.' },
  },
  notifications: {
    FIXTURE_ITEM_ADDED: {
      title: 'Елемент додано',
      description_one: 'У списку {{count}} елемент.',
      description_few: 'У списку {{count}} елементи.',
      description_many: 'У списку {{count}} елементів.',
      description_other: 'У списку {{count}} елемента.',
    },
    FIXTURE_NAME_SAVED: { title: 'Назву збережено', description: '«{{name}}» збережено.' },
  },
};

export const messages = defineMessages(en, uk);

declare module '@aegis/module-api' {
  interface ModuleMessages {
    fixture: typeof en;
  }
}
