import type { Meta, StoryObj } from '@storybook/react-vite';
import { FileCode, FileText, Folder, Home, Server, Settings, Slash } from 'lucide-react';

import {
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  Breadcrumbs,
  BreadcrumbSeparator,
} from './Breadcrumbs';
import { type BreadcrumbItemData } from './Breadcrumbs.types';

const DAYZ_ECONOMY_PATH: BreadcrumbItemData[] = [
  { id: 'home', label: 'Dashboard', href: '#dashboard', icon: <Home className="w-3.5 h-3.5" /> },
  { id: 'servers', label: 'Servers', href: '#servers', icon: <Server className="w-3.5 h-3.5" /> },
  { id: 'server', label: 'Aegis Chernarus Plus (EU-01)', href: '#servers/eu-01' },
  {
    id: 'economy',
    label: 'Central Economy',
    href: '#servers/eu-01/economy',
    icon: <Folder className="w-3.5 h-3.5" />,
  },
  { id: 'file', label: 'types.xml', icon: <FileCode className="w-3.5 h-3.5" /> },
];

const meta: Meta<typeof Breadcrumbs> = {
  title: 'Navigation/Breadcrumbs',
  component: Breadcrumbs,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
};

export default meta;
type Story = StoryObj<typeof Breadcrumbs>;

export const DataDriven: Story = {
  args: {
    items: DAYZ_ECONOMY_PATH,
  },
};

export const CompoundAPI: Story = {
  render: () => (
    <Breadcrumbs aria-label="Console navigation">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#servers" icon={<Server className="w-3.5 h-3.5" />}>
            Servers
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#servers/eu-01">Aegis Chernarus Plus</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#servers/eu-01/logs" icon={<FileText className="w-3.5 h-3.5" />}>
            Logs
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>DayZServer_x64.RPT</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumbs>
  ),
};

export const WithCustomSeparator: Story = {
  args: {
    items: [
      {
        id: 'settings',
        label: 'Global Settings',
        href: '#settings',
        icon: <Settings className="w-3.5 h-3.5" />,
      },
      { id: 'steam', label: 'SteamCMD Supervision', href: '#settings/steam' },
      { id: 'workshop', label: 'Workshop Storage Cache' },
    ],
    separator: <Slash className="w-3 h-3 text-[var(--color-text-muted)] opacity-60" />,
  },
};

export const CollapsedWithEllipsis: Story = {
  args: {
    items: [
      { id: 'root', label: 'Server Root', href: '#root', icon: <Server className="w-3.5 h-3.5" /> },
      { id: 'mpmissions', label: 'mpmissions', href: '#root/mpmissions' },
      {
        id: 'dayzOffline',
        label: 'dayzOffline.chernarusplus',
        href: '#root/mpmissions/dayzOffline',
      },
      { id: 'db', label: 'db', href: '#root/mpmissions/dayzOffline/db' },
      { id: 'types', label: 'types.xml' },
    ],
    maxItems: 3,
    itemsBeforeCollapse: 1,
    itemsAfterCollapse: 2,
  },
};

export const CompoundWithManualEllipsis: Story = {
  render: () => (
    <Breadcrumbs>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#root">Root</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbEllipsis onClick={() => alert('Expand path clicked')} />
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#db">db</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>types.xml</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumbs>
  ),
};

export const Collapsed: Story = {
  args: {
    'aria-label': 'Collapsed path',
    items: [
      { id: 'root', label: 'Root', href: '#root' },
      { id: 'a', label: 'Alpha', href: '#a' },
      { id: 'b', label: 'Beta', href: '#b' },
      { id: 'c', label: 'Gamma', href: '#c' },
      { id: 'page', label: 'Page' },
    ],
    maxItems: 3,
  },
  play: async ({ canvasElement }) => {
    const nav = canvasElement.querySelector('nav');
    const expand = nav?.querySelector<HTMLButtonElement>('button');
    if (!nav || !expand || nav.textContent?.includes('Alpha')) {
      throw new Error('The trail must start collapsed behind an ellipsis button.');
    }
    expand.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (!nav.textContent?.includes('Alpha')) throw new Error('Expanding must show hidden items.');
    const fewer = Array.from(nav.querySelectorAll('button')).find(
      b => !b.textContent?.includes('Alpha'),
    );
    if (!fewer) throw new Error('An expanded trail must offer "show fewer".');
    fewer.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (nav.textContent?.includes('Alpha')) throw new Error('"Show fewer" must collapse again.');
  },
};

export const RouterLink: Story = {
  render: () => (
    <Breadcrumbs aria-label="Router link">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink asChild href="#servers" className="custom-crumb">
            <a data-router-link="true">Servers</a>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>Logs</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumbs>
  ),
  play: ({ canvasElement }) => {
    const link = canvasElement.querySelector<HTMLAnchorElement>('a[data-router-link]');
    if (
      !link ||
      link.getAttribute('href') !== '#servers' ||
      !link.classList.contains('custom-crumb')
    ) {
      throw new Error('asChild must forward href and className to the child link.');
    }
  },
};
