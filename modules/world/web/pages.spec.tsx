// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import { ApiError, resolveApiErrorMessage } from '@aegis/module-api/web';
import { renderModulePage } from '@aegis/module-api/web/testing';

import { manifest } from '../manifest';

import * as part from '.';

const world = { manifest, part };

const PAGES = [
  ['map', 'en-US', 'Tactical Map'],
  ['loot', 'en-US', 'Loot Heatmap & Finder'],
  ['map', 'uk-UA', String(i18n.getResource('uk-UA', 'world', 'tactical.title'))],
  ['loot', 'uk-UA', String(i18n.getResource('uk-UA', 'world', 'loot.title'))],
] as const;

describe('world pages and menu', () => {
  it('puts Tactical map then Loot heatmap into the World section, in both languages', () => {
    expect(
      part.pages.map(page => [page.id, page.menu?.section, page.title, page.menu?.label]),
    ).toEqual([
      [
        'map',
        'world',
        { 'en-US': 'Tactical map', 'uk-UA': 'Тактична мапа' },
        { 'en-US': 'Tactical map', 'uk-UA': 'Тактична мапа' },
      ],
      [
        'loot',
        'world',
        { 'en-US': 'Loot heatmap', 'uk-UA': 'Теплова мапа луту' },
        { 'en-US': 'Loot heatmap', 'uk-UA': 'Теплова мапа луту' },
      ],
    ]);
  });

  it('is listed as World map and requires no addon', () => {
    expect(manifest.name).toEqual({ 'en-US': 'World map', 'uk-UA': 'Мапа світу' });
    expect(manifest.requires.addons).toEqual([]);
    expect(manifest.dataFolder).toBe('maps');
  });

  it.each(PAGES)(
    'shows %s in %s with its heading and the add-server empty state without a server',
    async (page, language, heading) => {
      const user = userEvent.setup();
      const api = vi.fn((_method: string, _url: string) => undefined);
      const { history } = await renderModulePage(world, page, { server: null, language, api });

      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/\b(tactical|loot|mapPacks)\.[a-z]/i);
      await user.click(
        screen.getByRole('button', { name: /^(Add DayZ Server|Додати сервер DayZ)$/ }),
      );
      await waitFor(() => expect(history.location.pathname).toBe('/settings/server'));
      // Packs belong to no server; nothing per server is asked for.
      expect(api.mock.calls.filter(([, url]) => url.includes('/servers/'))).toEqual([]);
    },
  );

  it.each([
    ['map', 'tactical'],
    ['loot', 'loot'],
  ])('loads %s from the module routes', async (page, data) => {
    const api = vi.fn((_method: string, _url: string) => undefined);
    await renderModulePage(world, page, { api });

    await waitFor(() =>
      expect(api.mock.calls.map(([, url]) => url)).toEqual(
        expect.arrayContaining([
          '/api/v1/modules/world/maps',
          `/api/v1/servers/11111111-1111-4111-8111-111111111111/modules/world/${data}`,
        ]),
      ),
    );
  });

  it.each(['MAP_PACK_NOT_FOUND', 'MAP_PACK_INVALID', 'MAP_TILE_NOT_FOUND'])(
    'gives the error %s its own text in both languages',
    async code => {
      await renderModulePage(world, 'map', { server: null });
      const error = new ApiError('raw', 400, { errorCode: code });

      for (const language of ['en-US', 'uk-UA']) {
        await i18n.changeLanguage(language);
        const text = resolveApiErrorMessage(error, 'fallback title', 'fallback description');
        expect(text.title).toBe(i18n.getResource(language, 'world', `errors.${code}.title`));
      }
    },
  );
});
