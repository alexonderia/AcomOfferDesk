import { useId, useState, type ReactNode } from 'react';
import { Box, ButtonBase, Collapse, Stack, Typography } from '@mui/material';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';

export const DisclosureSection = ({ title, summary, children, headerAction, defaultExpanded = false, expanded: controlledExpanded, onExpandedChange }: {
  title: string; summary?: string; children: ReactNode; defaultExpanded?: boolean;
  headerAction?: ReactNode;
  expanded?: boolean; onExpandedChange?: (expanded: boolean) => void;
}) => {
  const [localExpanded, setLocalExpanded] = useState(defaultExpanded);
  const expanded = controlledExpanded ?? localExpanded;
  const id = useId();
  return (
    <Box component="section" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        <Typography component="h3" sx={{ m: 0, flex: 1, minWidth: 0 }}>
          <ButtonBase id={`${id}-heading`} onClick={() => { setLocalExpanded(!expanded); onExpandedChange?.(!expanded); }}
            aria-expanded={expanded} aria-controls={id} sx={{ width: '100%', minHeight: 48, px: 1.5, py: 1, textAlign: 'left', justifyContent: 'space-between', gap: 1,
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
            <Stack spacing={0.25} sx={{ minWidth: 0 }}>
              <Typography component="span" variant="body2" sx={{
                fontWeight: 600
              }}>{title}</Typography>
              {summary ? <Typography component="span" variant="caption" sx={{
                color: "text.secondary"
              }}>{summary}</Typography> : null}
            </Stack>
            <ExpandMoreRounded sx={{ flexShrink: 0, color: 'text.secondary', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
          </ButtonBase>
        </Typography>
        {headerAction ? <Box sx={{ pr: 1, flexShrink: 0 }}>{headerAction}</Box> : null}
      </Box>
      <Collapse in={expanded}>
        <Box id={id} role="region" aria-labelledby={`${id}-heading`} sx={{ px: 1.5, pb: 1.5 }}>{children}</Box>
      </Collapse>
    </Box>
  );
};
