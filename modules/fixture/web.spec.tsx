// @vitest-environment jsdom
import { useTranslation } from 'react-i18next';

import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import { api, ApiError, defineMessages } from '@aegis/module-api/web';
import { renderModulePage, type RenderModulePageOptions } from '@aegis/module-api/web/testing';

import { createFixtureApi } from './web/api';
import { manifest } from './manifest';
import * as part from './web';

const BASE = '/api/v1/modules/fixture';
const fixture = { manifest, part };

const items = (count: number) => ({
  count,
  ids: Array.from({ length: count }, (_, i) => String(i)),
});
const failure = (status: number, errorCode: string, message = 'Server says no') =>
  Response.json({ statusCode: status, error: 'x', errorCode, message }, { status });
const never = () => new Promise<never>(() => undefined);

const open = (page: string, options?: RenderModulePageOptions) =>
  renderModulePage(fixture, page, options);
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.findByRole('button', { name });

describe('pages and menu', () => {
  it('names each page, its section and label, and leaves details out of the menu', () => {
    expect(
      part.pages.map(page => [page.id, page.menu?.section, page.menu?.label['en-US']]),
    ).toEqual([
      ['overview', 'world', 'Fixture overview'],
      ['form', 'configuration', 'Fixture form'],
      ['extra', 'expansion', 'Fixture extra'],
      ['details', undefined, undefined],
    ]);
    expect(part.pages[0].menu?.label['uk-UA']).toBe('Тестовий огляд');
    expect(part.pages[0].title['uk-UA']).toBe('Огляд тестового модуля');
  });

  it.each([
    ['overview', 'Fixture overview'],
    ['form', 'Fixture form'],
    ['extra', 'Fixture extra'],
    ['details', 'Fixture details'],
  ])('shows %s with one heading', async (page, title) => {
    await open(page, { api: () => Response.json(items(0)) });

    expect(await heading(title)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it.each(['overview', 'form', 'extra', 'details'])(
    'shows the no-server state on %s and leads to server settings',
    async page => {
      const answer = vi.fn(() => undefined);
      const user = userEvent.setup();
      const { history } = await open(page, { server: null, api: answer });

      await user.click(await button('Add DayZ Server'));

      await waitFor(() => expect(history.location.pathname).toBe('/settings/server'));
      expect(answer).not.toHaveBeenCalled();
    },
  );

  it('changes its texts on a language switch', async () => {
    await open('overview', { api: () => Response.json(items(2)) });
    await screen.findByText('2 items');

    await act(() => i18n.changeLanguage('uk-UA'));

    expect(await heading('Огляд тестового модуля')).toBeInTheDocument();
    expect(screen.getByText('2 елементи')).toBeInTheDocument();
    expect(await button('Додати елемент')).toBeInTheDocument();
  });

  it.each([
    [1, '1 елемент'],
    [2, '2 елементи'],
    [5, '5 елементів'],
  ])('uses the Ukrainian plural form for %i', async (count, text) => {
    await open('overview', { language: 'uk-UA', api: () => Response.json(items(count)) });

    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe('overview data', () => {
  it('shows a named placeholder and no buttons while loading', async () => {
    await open('overview', { api: never });

    expect(await screen.findByLabelText('Loading items')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
  });

  it('shows the empty state with its buttons', async () => {
    await open('overview', { api: () => Response.json(items(0)) });

    expect(await screen.findByText('No items yet')).toBeInTheDocument();
    expect(await button('Add item')).toBeEnabled();
  });

  it('shows its own notice when loading fails, and recovers', async () => {
    let fail = true;
    const user = userEvent.setup();
    await open('overview', {
      api: () => (fail ? failure(500, 'SOMETHING_NEW') : Response.json(items(1))),
    });
    expect(await screen.findByText('Could not load items')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();

    fail = false;
    await user.click(await button('Try again'));

    expect(await screen.findByText('1 item')).toBeInTheDocument();
  });

  async function pressRetry() {
    const answer = vi.fn<() => Promise<Response>>();
    answer.mockResolvedValueOnce(failure(500, 'SOMETHING_NEW'));
    let finish: ((response: Response) => void) | undefined;
    answer.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)));
    const user = userEvent.setup();
    await open('overview', { api: answer });
    const retry = await button('Try again');

    await user.click(retry);

    await waitFor(() => expect(retry).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByText('Could not load items')).toBeInTheDocument();
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
    return { retry, finish: (response: Response) => act(async () => finish?.(response)) };
  }

  it('keeps focus on Try again when the retry fails too', async () => {
    const { retry, finish } = await pressRetry();

    await finish(failure(500, 'SOMETHING_NEW'));

    await waitFor(() => expect(retry).not.toHaveAttribute('aria-busy'));
    expect(screen.getByText('Could not load items')).toBeInTheDocument();
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
  });

  it('moves focus to Add item when the retry succeeds', async () => {
    const { finish } = await pressRetry();

    await finish(Response.json(items(1)));

    expect(await button('Add item')).toHaveFocus();
    expect(screen.queryByText('Could not load items')).not.toBeInTheDocument();
  });

  it('does not take focus when the first load succeeds', async () => {
    await open('overview', { api: () => Response.json(items(1)) });

    expect(await button('Add item')).not.toHaveFocus();
  });

  it('adds an item with a green plural toast and refreshes the count', async () => {
    let count = 0;
    const user = userEvent.setup();
    const { toast } = await open('overview', {
      api: method => {
        if (method === 'POST') count += 1;
        return Response.json(items(count));
      },
    });

    await user.click(await button('Add item'));
    expect(await screen.findByText('1 item')).toBeInTheDocument();
    await user.click(await button('Add item'));
    expect(await screen.findByText('2 items')).toBeInTheDocument();

    expect(toast.success.mock.calls.map(call => call.slice(0, 2))).toEqual([
      ['Item added', 'The list has 1 item.'],
      ['Item added', 'The list has 2 items.'],
    ]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('refreshes cached data when the module data of the server is invalidated', async () => {
    let count = 1;
    const { queryClient } = await open('overview', { api: () => Response.json(items(count)) });
    await screen.findByText('1 item');
    count = 3;

    await act(() =>
      queryClient.invalidateQueries({
        queryKey: ['module-data', '11111111-1111-4111-8111-111111111111'],
      }),
    );

    expect(await screen.findByText('3 items')).toBeInTheDocument();
  });

  it('sends one request for a double press', async () => {
    const answer = vi.fn((method: string) =>
      method === 'POST' ? never() : Promise.resolve(Response.json(items(0))),
    );
    const user = userEvent.setup();
    await open('overview', { api: answer });

    await user.dblClick(await button('Add item'));

    expect(answer.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
  });

  it('raises a red toast, and no green one, when adding fails', async () => {
    const user = userEvent.setup();
    const { toast } = await open('overview', {
      api: method =>
        method === 'POST' ? failure(409, 'FIXTURE_ACTION_FAILED') : Response.json(items(0)),
    });

    await user.click(await button('Add item'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ['FIXTURE_ACTION_FAILED', 'Fixture action failed', 'The fixture action did not complete.'],
    ['SOMETHING_NEW', 'Operation Failed', 'Server says no'],
  ])('raises a red toast for %s and stays usable', async (code, title, description) => {
    const user = userEvent.setup();
    const { toast } = await open('overview', {
      api: method => (method === 'POST' ? failure(409, code) : Response.json(items(0))),
    });

    await user.click(await button('Trigger error'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0].slice(0, 2)).toEqual([title, description]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(await button('Trigger error')).toBeEnabled();
  });
});

describe('the name form', () => {
  async function submit(answer: (name: string) => Response) {
    const user = userEvent.setup();
    const view = await open('form', {
      api: (_method, _url, init) =>
        answer((JSON.parse(String(init.body)) as { name: string }).name),
    });
    const field = await screen.findByRole('textbox', { name: 'Name' });
    await user.type(field, 'Taken{Enter}');
    return { ...view, user, field };
  }

  it('raises a green toast and keeps the value', async () => {
    const { toast, field } = await submit(name => Response.json({ name }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0].slice(0, 2)).toEqual(['Name saved', '"Taken" is saved.']);
    expect(field).toHaveValue('Taken');
  });

  it('shows a taken name under the focused field without a toast, until it changes', async () => {
    const { toast, field, user } = await submit(() => failure(409, 'FIXTURE_NAME_TAKEN'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose another name.');
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription('Choose another name.');
    expect(toast.error).not.toHaveBeenCalled();

    await user.type(field, '2');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('raises a red toast for another failure and keeps the value', async () => {
    const { toast, field } = await submit(() => failure(409, 'FIXTURE_ACTION_FAILED'));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(field).toHaveValue('Taken');
  });
});

describe('the API of the web entry', () => {
  const fixtureApi = createFixtureApi(api);

  it('uploads a binary body with its content type', async () => {
    const answer = vi.fn(() => Response.json(items(1), { status: 201 }));
    await open('extra', { api: answer });
    const file = new Blob(['data']);

    await expect(fixtureApi.upload(file)).resolves.toEqual(items(1));

    const [method, url, init] = answer.mock.calls[0] as unknown as [string, string, RequestInit];
    expect([method, url]).toEqual(['POST', `${BASE}/items/upload`]);
    expect(init.body).toBe(file);
    expect(new Headers(init.headers).get('content-type')).toBe('application/octet-stream');
  });

  it('downloads a binary answer', async () => {
    await open('extra', { api: () => new Response('bytes') });

    const { blob } = await fixtureApi.download('a');

    expect(blob.size).toBe(5);
  });

  it('cancels a download', async () => {
    await open('extra', { api: never });
    const controller = new AbortController();

    const download = fixtureApi.download('a', controller.signal);
    controller.abort();

    await expect(download).rejects.toThrow();
  });

  it('deletes an item', async () => {
    const answer = vi.fn(() => new Response(null, { status: 204 }));
    await open('extra', { api: answer });

    await fixtureApi.remove('a');

    expect(answer).toHaveBeenCalledWith('DELETE', `${BASE}/items/a`, expect.anything());
  });

  it('rejects an expired session with the status of the server', async () => {
    await open('extra', { api: () => failure(401, 'AUTH_TOKEN_EXPIRED') });

    const error: unknown = await fixtureApi.list().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });
});

// Never called: these lines are checked by the type check only.
export function typeChecks() {
  const en = { title: 'x', count_one: 'x', count_other: 'x' };
  // @ts-expect-error uk-UA misses a key
  defineMessages(en, { count_one: 'x', count_other: 'x', count_few: 'x', count_many: 'x' });
  // @ts-expect-error uk-UA misses a plural form
  defineMessages(en, { title: 'x', count_one: 'x', count_other: 'x', count_few: 'x' });
  const noTitle = { errors: { CODE: { description: 'x' } } };
  // @ts-expect-error an error entry needs a title
  defineMessages(noTitle, noTitle as never);
  const noText = { errors: { CODE: { title: 'x' } } };
  // @ts-expect-error an error entry needs a description
  defineMessages(noText, noText as never);
  const noNoteTitle = { notifications: { CODE: { description: 'x' } } };
  // @ts-expect-error a notification entry needs a title
  defineMessages(noNoteTitle, noNoteTitle as never);
  const onePlural = { notifications: { CODE: { title: 'x', description_one: 'x' } } };
  // @ts-expect-error a plural entry needs description_one and description_other
  defineMessages(onePlural, onePlural as never);
  const plural = {
    notifications: { CODE: { title: 'x', description_one: 'x', description_other: 'x' } },
  };
  defineMessages(plural, plural as never);
  return function Keys() {
    const { t } = useTranslation('fixture');
    // @ts-expect-error the module has no such key
    return t('overview.nope');
  };
}
