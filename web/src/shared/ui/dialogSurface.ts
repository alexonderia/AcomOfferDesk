import { alpha, type Theme } from '@mui/material/styles';

export const compactDialogPaperSx = {
  m: { xs: 1.5, sm: 3 },
  width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 48px)' },
  maxHeight: 'calc(100dvh - 32px)',
  borderRadius: 2,
  bgcolor: 'background.paper',
} as const;

export const compactDialogTitleSx = { px: { xs: 2, sm: 3 }, py: 2, fontSize: 20, lineHeight: 1.3 } as const;
export const compactDialogContentSx = {
  px: { xs: 2, sm: 3 }, py: 2, overflowWrap: 'anywhere', overflowX: 'hidden',
  scrollbarWidth: 'thin', scrollbarGutter: 'stable',
} as const;
export const compactDialogActionsSx = {
  px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap', flexShrink: 0,
  '& > .MuiButton-root': { minHeight: { xs: 44, sm: 36 }, px: 2, fontSize: 14, borderRadius: 1, ml: '0 !important' },
  '& > .MuiButton-textPrimary': { color: 'primary.dark' },
  '& > .MuiButton-containedPrimary:not(.Mui-disabled)': { bgcolor: 'primary.dark' },
} as const;

export const compactDialogControlsSx = {
  '& .MuiDialogContent-root .MuiOutlinedInput-root:not(.MuiInputBase-multiline)': { minHeight: { xs: 44, sm: 40 } },
  '& .MuiDialogContent-root .MuiButton-root': { minHeight: { xs: 44, sm: 34 }, px: 1.5, fontSize: 13, borderRadius: 1 },
  '& .MuiInputAdornment-root .MuiIconButton-root': { minWidth: { xs: 40, sm: 32 }, minHeight: { xs: 40, sm: 32 }, p: 0.5 },
  '& .MuiInputAdornment-root .MuiSvgIcon-root': { fontSize: 20 },
} as const;

export const dialogFormGridSx = {
  display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2,
  '& > section, & > .MuiAlert-root': { gridColumn: '1 / -1' },
} as const;

export const dialogFormFullWidthSx = { gridColumn: '1 / -1', minWidth: 0 } as const;

export const dialogPaperSx = (theme: Theme) => ({
  borderRadius: 2,
  px: { xs: 2.5, sm: 3.5 },
  py: { xs: 3, sm: 3.5 },
  backgroundColor: theme.palette.background.default,
  maxHeight: 'min(760px, calc(100vh - 32px))',
  overflow: 'hidden',
  boxShadow: `0 24px 80px ${alpha(theme.palette.common.black, 0.18)}`,
});

export const dialogContentSx = {
  p: 0,
  overflowX: 'hidden',
  overflowY: 'auto',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': {
    display: 'none',
  },
} as const;
