import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Breadcrumbs } from '../breadcrumbs/Breadcrumbs';
import { FileUploader } from '../file-uploader/FileUploader';
import { Loader } from '../loader/Loader';
import { Notice } from '../notice/Notice';
import { NotificationMenu } from '../notification-menu/NotificationMenu';
import { Pagination } from '../pagination/Pagination';
import { Select } from '../select/Select';
import { Table, TableBody, TableEmpty } from '../table/Table';
import { CustomToast } from '../toast/CustomToast';

import { defaultMessages, UiMessagesProvider, useUiMessages } from './index';

// R-BLK-10 (docs-internal/product/ui-foundations.md, part C).
// Contract assumed here (the developer follows it):
// - libs/ui/src/messages/index.ts exports defaultMessages, UiMessagesProvider, useUiMessages.
// - Messages are nested by component: defaultMessages.<component>.<key>.
// - A message is a string, or a function taking ONE params object and returning a string.
// - <UiMessagesProvider messages={deepPartial}> merges over the parent provider (or defaults).

function Probe({ read }: { read: (m: ReturnType<typeof useUiMessages>) => string }) {
  return <span data-testid="probe">{read(useUiMessages())}</span>;
}

const withMessages = (messages: Parameters<typeof UiMessagesProvider>[0]['messages']) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <UiMessagesProvider messages={messages}>{children}</UiMessagesProvider>;
  };

describe('message provider', () => {
  it('gives English defaults without a provider', () => {
    render(<Probe read={m => m.loader.label} />);
    expect(screen.getByTestId('probe')).toHaveTextContent('Loading...');
    expect(screen.getByTestId('probe')).toHaveTextContent(defaultMessages.loader.label as string);
  });

  it('gives the same defaults with a provider that has no overrides', () => {
    render(
      <UiMessagesProvider>
        <Probe read={m => m.toast.dismiss as string} />
      </UiMessagesProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('Dismiss notification');
  });

  it('overrides one message and keeps every sibling default (deep partial)', () => {
    render(
      <UiMessagesProvider messages={{ pagination: { goToNext: 'Weiter' } }}>
        <Probe
          read={m => `${m.pagination.goToNext as string}|${m.pagination.goToPrevious as string}`}
        />
      </UiMessagesProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('Weiter|Go to previous page');
  });

  it('merges nested providers: the inner wins, the outer fills the rest', () => {
    render(
      <UiMessagesProvider
        messages={{ loader: { label: 'outer-loader' }, toast: { dismiss: 'outer-dismiss' } }}
      >
        <UiMessagesProvider messages={{ loader: { label: 'inner-loader' } }}>
          <Probe
            read={m =>
              [m.loader.label, m.toast.dismiss, m.pagination.goToNext].map(String).join('|')
            }
          />
        </UiMessagesProvider>
      </UiMessagesProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent(
      'inner-loader|outer-dismiss|Go to next page',
    );
  });

  it('supports function messages that take one params object', () => {
    render(
      <UiMessagesProvider
        messages={{ pagination: { page: ({ page }: { page: number }) => `Seite ${page}` } }}
      >
        <Probe read={m => (m.pagination.page as (p: { page: number }) => string)({ page: 3 })} />
      </UiMessagesProvider>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('Seite 3');
  });

  it('keeps every default message a string or a function', () => {
    const leaves: unknown[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'object' && node !== null) Object.values(node).forEach(walk);
      else leaves.push(node);
    };
    walk(defaultMessages);

    expect(leaves.length).toBeGreaterThan(20);
    expect(leaves.filter(v => typeof v !== 'string' && typeof v !== 'function')).toEqual([]);
  });
});

describe('components read the provider', () => {
  it('Loader label', () => {
    render(<Loader />, { wrapper: withMessages({ loader: { label: 'Laden...' } }) });
    expect(screen.getByRole('status')).toHaveTextContent('Laden...');
  });

  it('Loader label keeps an explicit prop over the provider', () => {
    render(<Loader label="Explicit" />, {
      wrapper: withMessages({ loader: { label: 'Laden...' } }),
    });
    expect(screen.getByRole('status')).toHaveTextContent('Explicit');
  });

  it('Pagination navigation labels, page label and row count', () => {
    render(
      <Pagination
        page={2}
        totalPages={5}
        totalItems={50}
        showFirstLast
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
      {
        wrapper: withMessages({
          pagination: {
            goToFirst: 'Zur ersten Seite',
            goToPrevious: 'Zur vorherigen Seite',
            goToNext: 'Zur naechsten Seite',
            goToLast: 'Zur letzten Seite',
            page: ({ page }: { page: number }) => `Seite ${page}`,
            rowsPerPage: 'Zeilen pro Seite:',
          },
        }),
      },
    );

    for (const name of [
      'Zur ersten Seite',
      'Zur vorherigen Seite',
      'Zur naechsten Seite',
      'Zur letzten Seite',
      'Seite 3',
    ]) {
      expect(screen.getByRole('button', { name }), name).toBeInTheDocument();
    }
    expect(screen.getByText('Zeilen pro Seite:')).toBeInTheDocument();
  });

  it('Pagination keeps the English labels without a provider', () => {
    render(<Pagination page={2} totalPages={5} showFirstLast onPageChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Page 3' })).toBeInTheDocument();
  });

  it('Pagination item count', () => {
    render(
      <Pagination page={1} totalPages={2} totalItems={30} pageSize={25} onPageChange={vi.fn()} />,
      {
        wrapper: withMessages({
          pagination: {
            showing: ({ from, to, total }: { from: number; to: number; total: number }) =>
              `${from}-${to} von ${total}`,
          },
        }),
      },
    );
    expect(screen.getByText('1-25 von 30')).toBeInTheDocument();
  });

  it('Breadcrumbs ellipsis label', async () => {
    const user = userEvent.setup();
    const items = ['A', 'B', 'C', 'D', 'E'].map(label => ({ label, href: `/${label}` }));
    render(
      <Breadcrumbs items={items} maxItems={3} itemsBeforeCollapse={1} itemsAfterCollapse={1} />,
      {
        wrapper: withMessages({ breadcrumbs: { showMore: 'Mehr anzeigen' } }),
      },
    );

    const ellipsis = screen.getByRole('button', { name: 'Mehr anzeigen' });
    await user.click(ellipsis);
    expect(screen.queryByRole('button', { name: 'Mehr anzeigen' })).not.toBeInTheDocument();
  });

  it('Toast dismiss label', () => {
    render(
      <CustomToast
        t={{
          id: 't1',
          visible: true,
          dismissed: false,
          type: 'custom',
          message: '',
          pauseDuration: 0,
          ariaProps: { role: 'status', 'aria-live': 'polite' },
          createdAt: 0,
        }}
        title="Saved"
      />,
      { wrapper: withMessages({ toast: { dismiss: 'Meldung schliessen' } }) },
    );
    expect(screen.getByRole('button', { name: 'Meldung schliessen' })).toBeInTheDocument();
  });

  it('Notice default close label', () => {
    render(<Notice onClose={vi.fn()}>Body</Notice>, {
      wrapper: withMessages({ notice: { dismiss: 'Hinweis schliessen' } }),
    });
    expect(screen.getByRole('button', { name: 'Hinweis schliessen' })).toBeInTheDocument();
  });

  it('Notice closeLabel prop beats the provider', () => {
    render(
      <Notice onClose={vi.fn()} closeLabel="Explicit close">
        Body
      </Notice>,
      { wrapper: withMessages({ notice: { dismiss: 'Hinweis schliessen' } }) },
    );
    expect(screen.getByRole('button', { name: 'Explicit close' })).toBeInTheDocument();
  });

  it('NotificationMenu item dismiss label and empty text', () => {
    const now = new Date().toISOString();
    const { rerender } = render(
      <NotificationMenu
        notifications={[
          { id: 'n1', title: 'Backup done', severity: 'success', timestamp: now, read: false },
        ]}
        onDismissItem={vi.fn()}
      />,
      {
        wrapper: withMessages({
          notificationMenu: {
            dismissItem: ({ title }: { title: string }) => `Schliessen: ${title}`,
            empty: 'Nichts los',
          },
        }),
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));
    expect(screen.getByRole('button', { name: 'Schliessen: Backup done' })).toBeInTheDocument();

    rerender(<NotificationMenu notifications={[]} />);
    expect(screen.getByText('Nichts los')).toBeInTheDocument();
  });

  it('TableEmpty default title', () => {
    render(
      <Table>
        <TableBody>
          <TableEmpty colSpan={2} />
        </TableBody>
      </Table>,
      { wrapper: withMessages({ table: { noRecords: 'Keine Eintraege' } }) },
    );
    expect(screen.getByText('Keine Eintraege')).toBeInTheDocument();
  });

  it('Select empty text', async () => {
    const user = userEvent.setup();
    render(<Select label="Pick" options={[]} />, {
      wrapper: withMessages({ select: { noOptions: 'Keine Optionen' } }),
    });

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('Keine Optionen')).toBeInTheDocument();
  });

  it('Select keeps the English empty text without a provider', async () => {
    const user = userEvent.setup();
    render(<Select label="Pick" options={[]} />);

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByText('No options available')).toBeInTheDocument();
  });

  it('FileUploader prompt', () => {
    render(<FileUploader label="Preset" />, {
      wrapper: withMessages({ fileUploader: { prompt: 'Datei waehlen oder hierher ziehen' } }),
    });
    expect(screen.getByText('Datei waehlen oder hierher ziehen')).toBeInTheDocument();
    expect(screen.queryByText(/click to upload/i)).not.toBeInTheDocument();
  });
});

// R-STR-2 (docs-internal/product/translations.md): the English kit default uses the singular for one.
describe('table.columnsHidden default', () => {
  it('says "1 column hidden" for one column', () => {
    expect(defaultMessages.table.columnsHidden({ count: 1 })).toBe('1 column hidden');
  });

  it('says "3 columns hidden" for three columns', () => {
    expect(defaultMessages.table.columnsHidden({ count: 3 })).toBe('3 columns hidden');
  });
});

// R-LNG-6 (docs-internal/product/translations.md): texts that were hard-coded now come from the dictionary.
describe('components read the new kit messages', () => {
  it('Pagination page status', () => {
    render(<Pagination page={2} totalPages={5} onPageChange={vi.fn()} />, {
      wrapper: withMessages({
        pagination: {
          pageOf: ({ page, total }: { page: number; total: number }) =>
            `Сторінка ${page} з ${total}`,
        },
      }),
    });
    expect(screen.getByRole('status')).toHaveTextContent('Сторінка 2 з 5');
  });

  it('NotificationMenu trigger name without unread items', () => {
    render(<NotificationMenu notifications={[]} />, {
      wrapper: withMessages({ notificationMenu: { triggerNoUnread: 'Сповіщення (нових немає)' } }),
    });
    expect(screen.getByRole('button', { name: 'Сповіщення (нових немає)' })).toBeInTheDocument();
  });

  it('NotificationMenu ariaLabel prop beats the provider', () => {
    render(<NotificationMenu notifications={[]} ariaLabel="Inbox" />, {
      wrapper: withMessages({ notificationMenu: { triggerNoUnread: 'Сповіщення (нових немає)' } }),
    });
    expect(screen.getByRole('button', { name: 'Inbox' })).toBeInTheDocument();
  });

  it('NotificationMenu trigger name, title, new count and mark-all-read label', () => {
    render(
      <NotificationMenu
        notifications={[
          {
            id: 'n1',
            title: 'Backup done',
            severity: 'success',
            timestamp: new Date().toISOString(),
            read: false,
          },
        ]}
        onMarkAllAsRead={vi.fn()}
      />,
      {
        wrapper: withMessages({
          notificationMenu: {
            title: 'Сповіщення',
            trigger: ({ count }: { count: number }) => `Сповіщення (непрочитаних: ${count})`,
            newCount: ({ count }: { count: number }) => `Нових: ${count}`,
            markAllRead: 'Позначити всі прочитаними',
          },
        }),
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сповіщення (непрочитаних: 1)' }));

    expect(screen.getByRole('dialog', { name: 'Сповіщення' })).toBeInTheDocument();
    expect(screen.getByText('Нових: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Позначити всі прочитаними' })).toBeInTheDocument();
  });
});

// R-STR-2 (docs-internal/product/translations.md): count messages use the singular for one.
describe('tagInput.maxTags default', () => {
  it('says "Maximum 1 tag allowed" for one tag', () => {
    expect(defaultMessages.tagInput.maxTags({ count: 1 })).toBe('Maximum 1 tag allowed');
  });

  it('says "Maximum 5 tags allowed" for five tags', () => {
    expect(defaultMessages.tagInput.maxTags({ count: 5 })).toBe('Maximum 5 tags allowed');
  });
});
