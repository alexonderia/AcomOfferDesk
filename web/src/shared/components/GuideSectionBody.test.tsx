import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuideSectionBody } from './GuideSectionBody';
import type { GuideBlock } from '@shared/content/roleGuideTypes';

describe('Guide illustrations', () => {
  it('keeps instructions readable when an image fails and resets the error for another chapter image', () => {
    const blocks = (src: string): GuideBlock[] => [
      { type: 'paragraph', text: 'Откройте собственное КП.' },
      { type: 'image', src, alt: 'Учебный пример', caption: 'Данные для обучения.' },
    ];
    const view = render(<GuideSectionBody blocks={blocks('/missing.png')} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText(/Иллюстрация недоступна/)).toBeInTheDocument();
    expect(screen.getByText('Откройте собственное КП.')).toBeInTheDocument();
    view.rerender(<GuideSectionBody blocks={blocks('/next.png')} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', '/next.png');
    expect(screen.getByRole('button', { name: 'Открыть иллюстрацию: Учебный пример' })).not.toHaveAttribute('href');
  });

  it('opens an image preview, changes scale and returns focus without navigating away', async () => {
    render(<GuideSectionBody blocks={[{ type: 'image', src: '/guides/system.png', alt: 'Состояние системы', caption: 'Пример панели.' }]} />);
    const trigger = screen.getByRole('button', { name: 'Открыть иллюстрацию: Состояние системы' });
    act(() => trigger.focus());
    fireEvent.click(trigger);
    const preview = screen.getByRole('dialog', { name: 'Предпросмотр иллюстрации' });
    expect(within(preview).getByRole('img', { hidden: true })).toHaveAttribute('src', '/guides/system.png');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(within(preview).getByRole('button', { name: 'Увеличить' }));
    expect(within(preview).getByText('125%')).toBeInTheDocument();
    fireEvent.keyDown(preview, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    expect(screen.getByText('100%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть предпросмотр' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the guide available after a preview error and allows retrying', () => {
    render(<GuideSectionBody blocks={[{ type: 'image', src: '/guides/system.png', alt: 'Пример', caption: 'Учебные данные.' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Открыть иллюстрацию: Пример' }));
    fireEvent.error(within(screen.getByRole('dialog')).getByRole('img', { hidden: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось загрузить иллюстрацию');
    expect(screen.getByRole('button', { name: 'Увеличить' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть предпросмотр' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть иллюстрацию: Пример' }));
    expect(within(screen.getByRole('dialog')).getByRole('img', { hidden: true })).toHaveAttribute('src', '/guides/system.png');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
