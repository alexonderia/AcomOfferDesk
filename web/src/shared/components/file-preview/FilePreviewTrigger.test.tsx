import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Button, Dialog } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmationDialog } from '../ConfirmationDialog';
import { FilePreviewTrigger } from './FilePreviewTrigger';

vi.mock('./FilePreviewDialog', () => ({
  FilePreviewDialog: ({ onClose }: { onClose: () => void }) => <Dialog open onClose={onClose}>
    <Button onClick={onClose}>Закрыть файл</Button>
  </Dialog>,
}));

describe('nested file preview', () => {
  it('restores keyboard focus to the trigger after closing the viewer inside a confirmation', async () => {
    render(<ConfirmationDialog open title="Проверка" confirmLabel="Отправить" onCancel={vi.fn()} onConfirm={vi.fn()}>
      <FilePreviewTrigger source={{ name: 'spec.png', downloadUrl: '/api/v1/files/1/download' }}>
        {open => <button onClick={open}>Спецификация</button>}
      </FilePreviewTrigger>
    </ConfirmationDialog>);
    const trigger = screen.getByRole('button', { name: 'Спецификация' });
    act(() => trigger.focus());
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Закрыть файл' }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.getByRole('dialog', { name: 'Проверка' })).toBeInTheDocument();
  });
});
