import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Autosuggest } from '../autosuggest/Autosuggest';
import { DatePicker } from '../date-picker/DatePicker';
import { FileUploader } from '../file-uploader/FileUploader';
import { PasswordInput } from '../input/PasswordInput';
import { LogViewer } from '../log-viewer/LogViewer';
import { FloatingMenu } from '../menu/FloatingMenu';
import { NotificationMenu } from '../notification-menu/NotificationMenu';
import { Select } from '../select/Select';
import { TagInput } from '../tag-input/TagInput';
import { TagSelect } from '../tag-input/TagSelect';

import { type UiMessagesOverride, UiMessagesProvider } from './index';

// R-LNG-6, D7 (docs-internal/product/translations.md): kit text that was hard-coded English now comes
// from UiMessages. A text prop, where the component has one, still wins over the message.

const UK: UiMessagesOverride = {
  fileUploader: {
    tooLarge: ({ size }: { size: string }) => `Файл більший за ${size}.`,
    invalidType: 'Тип файлу не підтримується.',
    onlyOne: ({ name }: { name: string }) => `Лише один файл. Використано ${name}.`,
    upTo: ({ size }: { size: string }) => `до ${size}`,
    selected: ({ name }: { name: string }) => `Вибрано ${name}`,
    removed: ({ name }: { name: string }) => `Вилучено ${name}`,
  },
  tagInput: {
    placeholder: 'Додати тег...',
    duplicate: 'Тег уже додано',
    maxTags: ({ count }: { count: number }) => `Не більше ${count} тегів`,
    invalid: 'Неприпустимий тег',
  },
  tagSelect: {
    placeholder: 'Виберіть...',
    searchPlaceholder: 'Шукати...',
    noOptions: 'Нічого не знайдено',
  },
  datePicker: { required: 'Потрібна дата.', outOfRange: 'Дата поза діапазоном.' },
  autosuggest: { placeholder: 'Пошук...', noResults: 'Нічого не знайдено' },
  select: { placeholder: 'Виберіть варіант...' },
  floatingMenu: { placeholder: 'Виберіть...' },
  passwordInput: { show: 'Показати пароль', hide: 'Сховати пароль' },
  logViewer: { empty: 'Рядків журналу ще немає.' },
  notificationMenu: { viewAll: 'Уся активність' },
};

function Uk({ children }: { children: ReactNode }) {
  return <UiMessagesProvider messages={UK}>{children}</UiMessagesProvider>;
}

const file = (name: string, size: number, type = 'application/json') =>
  new File([new Uint8Array(size)], name, { type });
const fileInput = (container: HTMLElement) =>
  container.querySelector('input[type="file"]') as HTMLInputElement;

describe('FileUploader messages', () => {
  it('shows the size limit and the too-large error from the messages', () => {
    const onError = vi.fn();
    const { container } = render(<FileUploader maxSizeBytes={1024} onError={onError} />, {
      wrapper: Uk,
    });

    expect(screen.getByText('до 1 KB')).toBeInTheDocument();
    fireEvent.change(fileInput(container), { target: { files: [file('big.json', 2048)] } });

    expect(screen.getByRole('alert')).toHaveTextContent('Файл більший за 1 KB.');
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'FILE_TOO_LARGE', message: 'Файл більший за 1 KB.' }),
    );
  });

  it('shows the invalid-type error from the messages', () => {
    const { container } = render(<FileUploader accept=".json" />, { wrapper: Uk });

    fireEvent.change(fileInput(container), {
      target: { files: [file('photo.png', 10, 'image/png')] },
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Тип файлу не підтримується.');
  });

  it('announces the selected and removed file and says only one file is used', async () => {
    const user = userEvent.setup();
    const { container } = render(<FileUploader />, { wrapper: Uk });

    fireEvent.change(fileInput(container), {
      target: { files: [file('a.json', 10), file('b.json', 10)] },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Вибрано a.json');
    expect(screen.getByText('Лише один файл. Використано a.json.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /a\.json/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Вилучено a.json');
  });

  it('keeps the announcement props over the messages', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <FileUploader
        selectedAnnouncement={name => `picked ${name}`}
        removedAnnouncement={name => `dropped ${name}`}
      />,
      { wrapper: Uk },
    );

    fireEvent.change(fileInput(container), { target: { files: [file('a.json', 10)] } });
    expect(screen.getByRole('status')).toHaveTextContent('picked a.json');

    await user.click(screen.getByRole('button', { name: /a\.json/ }));
    expect(screen.getByRole('status')).toHaveTextContent('dropped a.json');
  });
});

describe('TagInput messages', () => {
  const commit = (text: string) => {
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };

  it('shows the placeholder from the messages', () => {
    render(<TagInput value={[]} onChange={vi.fn()} />, { wrapper: Uk });
    expect(screen.getByPlaceholderText('Додати тег...')).toBeInTheDocument();
  });

  it('keeps the placeholder prop over the messages', () => {
    render(<TagInput value={[]} placeholder="Add a mod tag" onChange={vi.fn()} />, {
      wrapper: Uk,
    });
    expect(screen.getByPlaceholderText('Add a mod tag')).toBeInTheDocument();
  });

  it('shows the duplicate error from the messages', () => {
    render(<TagInput value={['pvp']} onChange={vi.fn()} />, { wrapper: Uk });
    commit('pvp');
    expect(screen.getByText('Тег уже додано')).toBeInTheDocument();
  });

  it('shows the max-tags error from the messages', () => {
    render(<TagInput value={['a', 'b']} maxTags={2} onChange={vi.fn()} />, { wrapper: Uk });
    commit('c');
    expect(screen.getByText('Не більше 2 тегів')).toBeInTheDocument();
  });

  it('shows the invalid error from the messages when validateTag returns false', () => {
    render(<TagInput value={[]} validateTag={() => false} onChange={vi.fn()} />, {
      wrapper: Uk,
    });
    commit('x');
    expect(screen.getByText('Неприпустимий тег')).toBeInTheDocument();
  });
});

describe('TagSelect messages', () => {
  const options = [{ value: 'a', label: 'Alpha' }];

  it('shows the placeholder, search placeholder and empty text from the messages', async () => {
    const user = userEvent.setup();
    render(<TagSelect options={options} value={[]} onChange={vi.fn()} />, { wrapper: Uk });

    expect(screen.getByText('Виберіть...')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox'));
    await user.type(screen.getByPlaceholderText('Шукати...'), 'zzz');
    expect(screen.getByText('Нічого не знайдено')).toBeInTheDocument();
  });

  it('keeps the text props over the messages', async () => {
    const user = userEvent.setup();
    render(
      <TagSelect
        options={options}
        value={[]}
        placeholder="Pick tags"
        searchPlaceholder="Find a tag"
        emptyText="No tags"
        onChange={vi.fn()}
      />,
      { wrapper: Uk },
    );

    expect(screen.getByText('Pick tags')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox'));
    await user.type(screen.getByPlaceholderText('Find a tag'), 'zzz');
    expect(screen.getByText('No tags')).toBeInTheDocument();
  });
});

describe('DatePicker messages', () => {
  const dateInput = (container: HTMLElement) =>
    container.querySelector('input[type="date"]') as HTMLInputElement;

  it('shows the required and out-of-range errors from the messages', () => {
    const { container, rerender } = render(<DatePicker required onChange={vi.fn()} />, {
      wrapper: Uk,
    });
    fireEvent.invalid(dateInput(container));
    expect(screen.getByText('Потрібна дата.')).toBeInTheDocument();

    rerender(<DatePicker required value="2025-09-01" minDate="2025-10-01" onChange={vi.fn()} />);
    fireEvent.invalid(dateInput(container));
    expect(screen.getByText('Дата поза діапазоном.')).toBeInTheDocument();
  });

  it('keeps requiredMessage over the messages', () => {
    const { container } = render(
      <DatePicker required requiredMessage="Pick a date." onChange={vi.fn()} />,
      { wrapper: Uk },
    );
    fireEvent.invalid(dateInput(container));
    expect(screen.getByText('Pick a date.')).toBeInTheDocument();
  });

  it('keeps rangeMessage over the messages', () => {
    const { container } = render(
      <DatePicker
        required
        value="2025-09-01"
        minDate="2025-10-01"
        rangeMessage="Too early."
        onChange={vi.fn()}
      />,
      { wrapper: Uk },
    );
    fireEvent.invalid(dateInput(container));
    expect(screen.getByText('Too early.')).toBeInTheDocument();
  });
});

describe('Autosuggest messages', () => {
  const props = {
    items: [] as { id: string }[],
    onChange: vi.fn(),
    onSelect: vi.fn(),
    getOptionKey: (item: { id: string }) => item.id,
    getOptionLabel: (item: { id: string }) => item.id,
  };

  it('shows the placeholder and the no-results text from the messages', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Autosuggest {...props} value="" />, { wrapper: Uk });
    expect(screen.getByPlaceholderText('Пошук...')).toBeInTheDocument();

    rerender(<Autosuggest {...props} value="nothing" />);
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('Нічого не знайдено')).toBeInTheDocument();
  });

  it('keeps the placeholder and emptyText props over the messages', async () => {
    const user = userEvent.setup();
    render(<Autosuggest {...props} value="nothing" placeholder="Find" emptyText="None" />, {
      wrapper: Uk,
    });

    expect(screen.getByPlaceholderText('Find')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('None')).toBeInTheDocument();
  });
});

describe('Select and FloatingMenu placeholders', () => {
  const options = [{ value: 'a', label: 'Alpha' }];

  it('Select shows the placeholder from the messages', () => {
    render(<Select options={options} />, { wrapper: Uk });
    expect(screen.getByText('Виберіть варіант...')).toBeInTheDocument();
  });

  it('Select keeps the placeholder prop', () => {
    render(<Select options={options} placeholder="Choose one" />, { wrapper: Uk });
    expect(screen.getByText('Choose one')).toBeInTheDocument();
  });

  it('FloatingMenu shows the placeholder from the messages', () => {
    render(<FloatingMenu options={options} onChange={vi.fn()} />, { wrapper: Uk });
    expect(screen.getByText('Виберіть...')).toBeInTheDocument();
  });

  it('FloatingMenu keeps the placeholder prop', () => {
    render(<FloatingMenu options={options} placeholder="Sort by" onChange={vi.fn()} />, {
      wrapper: Uk,
    });
    expect(screen.getByText('Sort by')).toBeInTheDocument();
  });
});

describe('PasswordInput messages', () => {
  it('names the toggle with the show and hide messages', async () => {
    const user = userEvent.setup();
    render(<PasswordInput label="Password" />, { wrapper: Uk });

    await user.click(screen.getByRole('button', { name: 'Показати пароль' }));
    expect(screen.getByRole('button', { name: 'Сховати пароль' })).toBeInTheDocument();
  });
});

describe('LogViewer empty text', () => {
  it('shows the empty text from the messages', () => {
    render(<LogViewer lines={[]} ariaLabel="Log" />, { wrapper: Uk });
    expect(screen.getByText('Рядків журналу ще немає.')).toBeInTheDocument();
  });

  it('keeps the emptyText prop', () => {
    render(<LogViewer lines={[]} ariaLabel="Log" emptyText="Nothing yet" />, { wrapper: Uk });
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
  });
});

describe('NotificationMenu view-all link', () => {
  it('shows the view-all text from the messages', () => {
    render(<NotificationMenu notifications={[]} onViewAll={vi.fn()} />, { wrapper: Uk });
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button', { name: /Уся активність/ })).toBeInTheDocument();
  });

  it('keeps the viewAllLabel prop', () => {
    render(<NotificationMenu notifications={[]} onViewAll={vi.fn()} viewAllLabel="History" />, {
      wrapper: Uk,
    });
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button', { name: /History/ })).toBeInTheDocument();
  });
});
