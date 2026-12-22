import CloseOutlined from '@mui/icons-material/CloseOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import ChevronLeftRounded from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined';
import { Alert, Box, Button, ButtonBase, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { downloadFile } from '@shared/api/fileDownload';
import { buildDocumentPreview, buildSpreadsheetPreview, decodePreviewText, FilePreviewError, getPreviewKind, loadPreviewBlob, MAX_PREVIEW_BYTES, type FilePreviewSource, type SpreadsheetPreview } from '@shared/lib/files/preview';
import { ImageFilePreview } from './ImageFilePreview';
import { PreviewZoomControls } from './PreviewZoomControls';
import type { FilePreviewGallery } from './types';
import { FilePreviewThumbnail } from './FilePreviewThumbnail';

const PdfFilePreview = lazy(async () => ({ default: (await import('./PdfFilePreview')).PdfFilePreview }));

type Props = { source: FilePreviewSource; gallery?: FilePreviewGallery; onClose: () => void; onDownload?: () => void | Promise<void> };
type Content = { blob: Blob; objectUrl?: string; html?: string; sheets?: SpreadsheetPreview; text?: string; truncated?: boolean };

export const FilePreviewDialog = ({ source: initialSource, gallery, onClose, onDownload }: Props) => {
  const items = gallery?.items.length ? gallery.items : [{ source: initialSource, onDownload }];
  const [viewMode, setViewMode] = useState<'preview' | 'gallery'>('preview');
  const [selectedIndex, setSelectedIndex] = useState(() => Math.max(0, Math.min(gallery?.initialIndex ?? 0, (gallery?.items.length ?? 1) - 1)));
  const selectedItem = items[selectedIndex];
  const source = selectedItem?.source ?? initialSource;
  const previewBlob = selectedItem?.previewBlob;
  const selectedDownload = selectedItem?.onDownload ?? (gallery ? undefined : onDownload);
  const kind = getPreviewKind(source.name);
  const [content, setContent] = useState<Content | null>(null);
  const [busy, setBusy] = useState(kind !== 'unsupported');
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const downloadFocusTarget = useRef<HTMLElement | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (downloading) return;
    const target = downloadFocusTarget.current;
    downloadFocusTarget.current = null;
    if (target?.isConnected && document.activeElement?.contains(target)) target.focus();
  }, [downloading]);

  // Depend on source primitives: parent list rerenders must not re-download a document.
  const { name, downloadUrl, file } = source;
  useEffect(() => {
    if (kind === 'unsupported') return;
    let active = true;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    setBusy(true); setError(null); setContent(null); setSheetIndex(0); setZoom(1);
    const load = async () => {
      try {
        if (previewBlob && previewBlob.size > MAX_PREVIEW_BYTES) throw new FilePreviewError('Для предпросмотра доступны файлы до 20 МБ. Скачайте файл для просмотра.');
        const blob = previewBlob ?? (await loadPreviewBlob(file ? { name, file } : { name, downloadUrl: downloadUrl! }, controller.signal));
        const next: Content = { blob };
        if (kind === 'docx') next.html = await buildDocumentPreview(blob);
        if (kind === 'xlsx') next.sheets = await buildSpreadsheetPreview(blob);
        if (kind === 'text') {
          next.text = decodePreviewText(await blob.slice(0, 512 * 1024).arrayBuffer());
          next.truncated = blob.size > 512 * 1024;
        }
        if (!active) return;
        if (kind === 'image') { objectUrl = URL.createObjectURL(blob); next.objectUrl = objectUrl; }
        setContent(next);
      } catch (e) { if (active) setError(e instanceof FilePreviewError ? e.message : 'Не удалось открыть файл. Скачайте его для просмотра.'); }
      finally { if (active) setBusy(false); }
    };
    void load();
    return () => { active = false; controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selectedIndex, kind, name, downloadUrl, file, previewBlob, revision]);

  const download = async () => {
    downloadFocusTarget.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDownloading(true);
    setDownloadError(null);
    try {
      if (selectedDownload) await selectedDownload();
      else if (source.file) {
        const url = URL.createObjectURL(source.file);
        const link = document.createElement('a');
        link.href = url; link.download = source.name; link.click();
        URL.revokeObjectURL(url);
      } else await downloadFile(source.downloadUrl, source.name);
    } catch { setDownloadError('Не удалось скачать файл. Проверьте доступ и повторите попытку.'); }
    finally { setDownloading(false); }
  };
  const selectFile = (index: number) => {
    if (index < 0 || index >= items.length || index === selectedIndex) return;
    setSelectedIndex(index); setZoom(1); setSheetIndex(0); setContent(null); setError(null); setDownloadError(null);
    setBusy(getPreviewKind(items[index].source.name) !== 'unsupported');
  };
  const sheet = content?.sheets?.[sheetIndex];
  return (
    <Dialog open onClose={onClose} onClick={(event) => event.stopPropagation()} maxWidth={gallery ? 'md' : 'xl'} fullWidth aria-labelledby="file-preview-title"
      onKeyDown={(event) => {
        if (viewMode !== 'preview' || event.defaultPrevented || (event.target as HTMLElement).closest('input, textarea, select, [role="slider"], [role="combobox"], [contenteditable="true"]')) return;
        if (event.key === 'ArrowLeft') { event.preventDefault(); selectFile(selectedIndex - 1); }
        if (event.key === 'ArrowRight') { event.preventDefault(); selectFile(selectedIndex + 1); }
      }}
      slotProps={{
        paper: { sx: { m: { xs: 1, sm: 3 }, width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 48px)' }, height: gallery ? 'min(780px, calc(100dvh - 32px))' : 'calc(100dvh - 24px)', maxHeight: 'calc(100dvh - 24px)' } }
      }}>
      <DialogTitle id="file-preview-header" component="div" sx={{ flexShrink: 0 }}>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap"
          }}>
          <Box sx={{ minWidth: 0, flex: '1 1 180px' }}><Typography id="file-preview-title" component="h2" variant="h5">{gallery?.title ?? 'Предпросмотр файла'}</Typography><Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{source.name}</Typography></Box>
          <Stack direction="row" spacing={0.5} sx={{
            flexShrink: 0
          }}>
            <Button size="small" startIcon={<DownloadOutlined />} disabled={downloading} onClick={() => void download()}>Скачать</Button>
            <IconButton size="small" aria-label="Закрыть предпросмотр" onClick={onClose}><CloseOutlined /></IconButton>
          </Stack>
        </Stack>
        <ToggleButtonGroup exclusive size="small" value={viewMode} onChange={(_, value: 'preview' | 'gallery' | null) => { if (value) setViewMode(value); }} aria-label="Режим предпросмотра" sx={{ mt: 1 }}>
          <ToggleButton value="preview" aria-label="Просмотр файла">Просмотр</ToggleButton>
          <ToggleButton value="gallery" aria-label="Галерея">Галерея</ToggleButton>
        </ToggleButtonGroup>
        {viewMode === 'preview' && items.length > 1 ? <Stack
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            mt: 1
          }}>
          <IconButton aria-label="Предыдущее вложение" disabled={selectedIndex === 0} onClick={() => selectFile(selectedIndex - 1)}><ChevronLeftRounded /></IconButton>
          <Typography variant="body2" aria-live="polite">Файл {selectedIndex + 1} из {items.length}</Typography>
          <IconButton aria-label="Следующее вложение" disabled={selectedIndex === items.length - 1} onClick={() => selectFile(selectedIndex + 1)}><ChevronRightRounded /></IconButton>
        </Stack> : null}
        {viewMode === 'preview' && kind !== 'unsupported' ? <PreviewZoomControls zoom={zoom} onChange={setZoom} disabled={busy || !content} /> : null}
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 1, sm: 2 }, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1.5, overflow: 'hidden' }}>
        {viewMode === 'gallery' ? <Box role="region" aria-label="Галерея файлов" sx={{ overflowY: 'auto', minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 1.5, alignContent: 'start', p: 0.5 }}>
          {items.map((item, index) => <ButtonBase key={index} onClick={() => { selectFile(index); setViewMode('preview'); }}
            aria-label={`Открыть вложение ${index + 1}: ${item.source.name}`} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', border: '1px solid', borderColor: index === selectedIndex ? 'primary.main' : 'divider', borderRadius: 1.5, overflow: 'hidden',
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
            <Box sx={{ height: 120 }}><FilePreviewThumbnail item={index === selectedIndex && content?.objectUrl ? { ...item, thumbnailUrl: content.objectUrl } : item} /></Box>
            <Typography variant="body2" sx={{ p: 1, width: '100%', overflowWrap: 'anywhere', textAlign: 'left' }}>{item.source.name}</Typography>
          </ButtonBase>)}
        </Box> : null}
        <Stack spacing={1.5} sx={{ flex: 1, minHeight: 0, minWidth: 0, display: viewMode === 'preview' ? 'flex' : 'none' }}>
          {busy ? <Stack direction="row" spacing={1}><CircularProgress size={20} /><Typography role="status">Загружаем предпросмотр…</Typography></Stack> : null}
          {error ? <Alert severity="error" action={<Button onClick={() => setRevision((value) => value + 1)}>Повторить</Button>}>{error}</Alert> : null}
          {downloadError ? <Alert severity="error" action={<Button disabled={downloading} onClick={() => void download()}>Повторить скачивание</Button>}>{downloadError}</Alert> : null}
          {kind === 'unsupported' ? <Alert severity="info">Предпросмотр этого формата недоступен. Скачайте файл, чтобы открыть его на устройстве.</Alert> : null}
          {content && kind === 'pdf' ? <Suspense fallback={<Typography role="status">Открываем PDF…</Typography>}><PdfFilePreview blob={content.blob} zoom={zoom} /></Suspense> : null}
          {content?.objectUrl ? <ImageFilePreview url={content.objectUrl} name={source.name} zoom={zoom} onError={() => setError('Не удалось отобразить изображение. Скачайте исходный файл.')} /> : null}
          {content?.html !== undefined ? <>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>Упрощённое отображение DOCX. Для исходного оформления скачайте документ.</Typography>
            <Box component="iframe" title={`Документ ${source.name}`} sandbox="" referrerPolicy="no-referrer" srcDoc={content.html.replace('</head>', `<style>body{zoom:${zoom}}</style></head>`)} sx={{ width: '100%', flex: 1, minHeight: 0, border: '1px solid', borderColor: 'divider', bgcolor: '#fff' }} />
          </> : null}
          {content?.sheets ? <>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>Просмотр значений ячеек. Формулы не пересчитываются, исходное оформление доступно в скачанном файле.</Typography>
            {content.sheets.length ? <TextField select size="small" label="Лист" value={sheetIndex} onChange={(event) => setSheetIndex(Number(event.target.value))}>
              {content.sheets.map((item, index) => <MenuItem key={`${index}-${item.name}`} value={index}>{item.name}</MenuItem>)}
            </TextField> : <Typography>В книге нет листов для просмотра.</Typography>}
            {sheet?.truncated ? <Alert severity="info">Показаны первые 500 строк и 50 столбцов. Полные данные доступны при скачивании.</Alert> : null}
            {sheet && sheet.rows.length > 0 ? <TableContainer sx={{ flex: 1, minHeight: 0, border: '1px solid', borderColor: 'divider' }}>
              <Table stickyHeader size="small" aria-label={`Лист ${sheet.name}`} sx={{ zoom }}>
                <TableHead><TableRow><TableCell>№</TableCell>{Array.from({ length: Math.max(...sheet.rows.map((row) => row.length)) }, (_, index) => <TableCell key={index}>{index + 1}</TableCell>)}</TableRow></TableHead>
                <TableBody>{sheet.rows.map((row, rowIndex) => <TableRow key={rowIndex}><TableCell component="th" scope="row">{rowIndex + 1}</TableCell>{row.map((cell, index) => <TableCell key={index} sx={{ minWidth: 110, maxWidth: 450, overflowWrap: 'anywhere' }}>{cell}</TableCell>)}</TableRow>)}</TableBody>
              </Table>
            </TableContainer> : sheet ? <Typography>Лист пуст.</Typography> : null}
          </> : null}
          {content?.text !== undefined ? <>
            {content.truncated ? <Alert severity="info">Показано начало файла. Полный текст доступен при скачивании.</Alert> : null}
            <Box component="pre" sx={{ m: 0, flex: 1, minHeight: 0, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 * zoom }}>{content.text}</Box>
          </> : null}
        </Stack>
        {viewMode === 'preview' && items.length > 1 ? <Stack direction="row" spacing={1} sx={{ overflowX: 'auto', p: 0.5, flexShrink: 0 }} aria-label="Вложения">
          {items.map((item, index) => <ButtonBase key={index} onClick={() => selectFile(index)} title={item.source.name}
            aria-label={`Открыть вложение ${index + 1}: ${item.source.name}`} aria-pressed={selectedIndex === index}
            sx={{ width: 56, height: 56, flexShrink: 0, border: '2px solid', borderColor: selectedIndex === index ? 'primary.main' : 'divider', borderRadius: 1, overflow: 'hidden',
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
            {item.thumbnailUrl ? <Box component="img" src={item.thumbnailUrl} alt={item.source.name} sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <Stack sx={{
              alignItems: "center"
            }}><InsertDriveFileOutlined fontSize="small" /><Typography variant="caption">{item.source.name.split('.').pop()?.toUpperCase().slice(0, 5)}</Typography></Stack>}
          </ButtonBase>)}
        </Stack> : null}
      </DialogContent>
    </Dialog>
  );
};
