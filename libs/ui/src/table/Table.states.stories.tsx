import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  Table,
  TableBody,
  type TableColumnItem,
  TableColumnVisibility,
  TableHead,
  TableHeader,
  TableRow,
} from './';

const meta: Meta<typeof Table> = {
  title: 'Components/Table/States',
  component: Table,
  parameters: { layout: 'padded' },
};

export default meta;
type Story = StoryObj<typeof Table>;

export const Loading: Story = {
  render: () => (
    <Table aria-label="Loading table">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Players</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody isLoading loadingRows={3} loadingColumns={3} />
    </Table>
  ),
  play: ({ canvasElement }) => {
    const body = canvasElement.querySelector('tbody');
    const cells = body?.querySelectorAll('td') ?? [];
    if (body?.getAttribute('aria-busy') !== 'true' || cells.length !== 3) {
      throw new Error('A loading body must be busy and render loadingRows skeleton rows.');
    }
    if (cells[0].getAttribute('colspan') !== '3') {
      throw new Error('The skeleton cell must span loadingColumns.');
    }
    if (!body?.querySelector('[role="status"]')?.textContent) {
      throw new Error('The loading body must announce itself.');
    }
  },
};

const COLUMNS: TableColumnItem[] = [
  { id: 'name', label: 'Name', isVisible: true, canHide: false },
  { id: 'category', label: 'Category', isVisible: true },
  { id: 'nominal', label: 'Nominal', isVisible: true },
];

function ColumnMoveDemo() {
  const [columns, setColumns] = useState(COLUMNS);
  return (
    <TableColumnVisibility
      columns={columns}
      onColumnVisibilityChange={(id, isVisible) =>
        setColumns(prev => prev.map(c => (c.id === id ? { ...c, isVisible } : c)))
      }
      onColumnsReorder={setColumns}
    />
  );
}

export const ColumnMoveAnnouncement: Story = {
  render: () => <ColumnMoveDemo />,
  play: async () => {
    const wait = () => new Promise(resolve => setTimeout(resolve, 50));
    const trigger = Array.from(document.querySelectorAll('button')).find(b =>
      /columns/i.test(b.textContent ?? ''),
    );
    trigger?.click();
    await wait();
    const grip = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Reorder Category column"]',
    );
    if (!grip) throw new Error('The column menu must offer a reorder handle.');
    grip.focus();
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await wait();
    const status = Array.from(document.querySelectorAll('[role="status"]')).find(el =>
      el.textContent?.startsWith('Moved Category'),
    );
    if (!status) throw new Error('A keyboard column move must be announced.');
  },
};
