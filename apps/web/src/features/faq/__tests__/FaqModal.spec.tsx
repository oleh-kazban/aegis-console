import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FaqModal } from '../FaqModal';
import { useFaqStore } from '../useFaqStore';
import * as useStaticDocModule from '../useStaticDoc';

vi.mock('../useStaticDoc', () => ({
  useStaticDoc: vi.fn(),
}));

describe('FaqModal', () => {
  const mockRefetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useFaqStore.setState({
      isOpen: false,
      activeTab: 'faq',
      searchQuery: '',
    });

    vi.mocked(useStaticDocModule.useStaticDoc).mockReturnValue({
      data: '# Operator Cheatsheet\n\n## Network Ports\n2302 UDP Game Port',
      isLoading: false,
      isError: false,
      error: null,
      refetch: mockRefetch,
    } as unknown as ReturnType<typeof useStaticDocModule.useStaticDoc>);
  });

  it('renders nothing when isOpen is false', () => {
    useFaqStore.setState({ isOpen: false });
    render(<FaqModal />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('When isOpen is true', () => {
    beforeEach(() => {
      useFaqStore.setState({ isOpen: true, activeTab: 'faq' });
    });

    it('renders a native dialog labelled by its title with header content', () => {
      render(<FaqModal />);

      const dialog = screen.getByRole('dialog', { name: 'Documentation & Knowledge Base' });
      expect(dialog.tagName).toBe('DIALOG');
      expect(dialog).toHaveAttribute('open');
      expect(
        screen.getByRole('heading', { level: 2, name: 'Documentation & Knowledge Base' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close dialog' })).toBeInTheDocument();
    });

    it('closes modal when close button is clicked', () => {
      render(<FaqModal />);

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));

      expect(useFaqStore.getState().isOpen).toBe(false);
    });

    it('closes modal on backdrop click outside the dialog card', () => {
      render(<FaqModal />);

      fireEvent.click(screen.getByRole('dialog'));

      expect(useFaqStore.getState().isOpen).toBe(false);
    });

    it('does not close modal when clicking inside dialog card content', () => {
      render(<FaqModal />);

      const heading = screen.getByText('Documentation & Knowledge Base');
      fireEvent.click(heading);

      expect(useFaqStore.getState().isOpen).toBe(true);
    });

    it('closes modal when Escape key is pressed', () => {
      render(<FaqModal />);

      // jsdom does not turn the Escape key into the native `cancel` event, so fire it on the dialog.
      const cancelEvent = new Event('cancel', { cancelable: true });
      fireEvent(screen.getByRole('dialog'), cancelEvent);

      expect(cancelEvent.defaultPrevented).toBe(true);
      expect(useFaqStore.getState().isOpen).toBe(false);
    });

    it('switches tabs and fetches corresponding documentation slug', () => {
      render(<FaqModal />);

      expect(useStaticDocModule.useStaticDoc).toHaveBeenCalledWith('faq');

      const releaseHistoryTab = screen.getByRole('tab', { name: /Release History/i });
      fireEvent.click(releaseHistoryTab);

      expect(useFaqStore.getState().activeTab).toBe('history');
    });

    it('updates searchQuery when typing in search input', () => {
      render(<FaqModal />);

      const searchInput = screen.getByRole('searchbox');
      fireEvent.change(searchInput, { target: { value: 'ports' } });

      expect(useFaqStore.getState().searchQuery).toBe('ports');
      expect(searchInput).toHaveValue('ports');
    });

    it('renders clear search button when query is not empty and clears query on click', () => {
      useFaqStore.setState({ searchQuery: 'existing query' });
      render(<FaqModal />);

      const clearBtn = screen.getByLabelText('Clear search');
      expect(clearBtn).toBeInTheDocument();

      fireEvent.click(clearBtn);

      expect(useFaqStore.getState().searchQuery).toBe('');
    });

    it('displays loading spinner when content is loading', () => {
      vi.mocked(useStaticDocModule.useStaticDoc).mockReturnValue({
        data: undefined,
        isLoading: true,
        isError: false,
        error: null,
        refetch: mockRefetch,
      } as unknown as ReturnType<typeof useStaticDocModule.useStaticDoc>);

      render(<FaqModal />);

      expect(screen.getByText('Loading documentation...')).toBeInTheDocument();
    });

    it('displays error state and calls refetch when Retry is clicked', () => {
      vi.mocked(useStaticDocModule.useStaticDoc).mockReturnValue({
        data: undefined,
        isLoading: false,
        isError: true,
        error: new Error('Failed to fetch documentation: 500 Internal Server Error'),
        refetch: mockRefetch,
      } as unknown as ReturnType<typeof useStaticDocModule.useStaticDoc>);

      render(<FaqModal />);

      // A failed static fetch is not an API error: show the dictionary text, not the Error text.
      expect(screen.getByText('Documentation Unavailable')).toBeInTheDocument();
      expect(screen.getByText('Could not load static documentation content.')).toBeInTheDocument();
      expect(screen.queryByText(/Failed to fetch documentation/)).not.toBeInTheDocument();

      const retryBtn = screen.getByRole('button', { name: 'Retry' });
      fireEvent.click(retryBtn);

      expect(mockRefetch).toHaveBeenCalledTimes(1);
    });
  });
});
