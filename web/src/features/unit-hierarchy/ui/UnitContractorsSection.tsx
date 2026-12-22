import { useState } from 'react';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { IconButton, Tooltip } from '@mui/material';
import type { UnitMember } from '@shared/api/units';
import { DisclosureSection } from '@shared/components/DisclosureSection';
import { PeopleFlatList } from './PeopleTree';
import { outlinedIconButtonSx } from './unitHierarchyStyles';

export const UnitContractorsSection = ({ members, expandForSearch = false, onEdit, editLabel = 'Редактировать контрагентов' }: {
  members: UnitMember[];
  expandForSearch?: boolean;
  onEdit?: (() => void) | undefined;
  editLabel?: string;
}) => {
  const [expanded, setExpanded] = useState(false);
  if (members.length === 0 && !onEdit) return null;
  return (
    <DisclosureSection title={`Контрагенты (${members.length})`}
      headerAction={onEdit ? (
        <Tooltip title="Редактировать контрагентов">
          <IconButton size="small" aria-label={editLabel} onClick={onEdit}
            sx={{ ...outlinedIconButtonSx, minWidth: { xs: 44, md: 32 }, minHeight: { xs: 44, md: 32 } }}>
            <EditOutlinedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      ) : undefined}
      expanded={expandForSearch || expanded} onExpandedChange={setExpanded}>
      <PeopleFlatList hideHeader emptyLabel="Контрагенты пока не добавлены." members={members} title="Контрагенты" />
    </DisclosureSection>
  );
};
