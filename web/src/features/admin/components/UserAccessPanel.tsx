import { useMemo, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, Typography } from '@mui/material';
import { DisclosureSection } from '@shared/components/DisclosureSection';
import { ValidatedTextField } from '@shared/components/forms/ValidatedTextField';
import type { UserAccessModel } from '../model/useUserAccess';
import { UserAccessGuide } from './UserAccessGuide';

export const UserAccessPanel = ({ access }: { access: UserAccessModel }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const groups = useMemo(() => {
    const result = new Map<string, NonNullable<typeof access.state>['accesses']>();
    for (const item of access.state?.accesses ?? []) {
      if (!`${item.label} ${item.group} ${item.description} ${item.scopeDescription} ${item.conditions} ${item.assignmentGuidance} ${item.implementationLabel}`.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))) continue;
      if (filter === 'individual' && item.grantedViaRole) continue;
      if (filter === 'role' && !item.grantedViaRole) continue;
      if (filter === 'absent' && (item.grantedViaRole || access.selected.has(item.code))) continue;
      result.set(item.group, [...(result.get(item.group) ?? []), item]);
    }
    return [...result];
  }, [access.state, access.selected, query, filter]);
  const dirty = Boolean(access.changes.added + access.changes.removed);
  const disabled = !access.state?.canManage || access.saving;

  return <Stack spacing={1.5} component="section" aria-label="Конструктор доступов пользователя">
    <UserAccessGuide />
    <Alert severity="info">«По роли» — доступ входит в роль сотрудника. «Индивидуальный доступ» — не входит в его роль и назначается отдельно. Галочка показывает, назначен ли доступ; изменения применяются после сохранения.</Alert>
    {access.loading ? <Typography role="status">Загрузка доступов…</Typography> : null}
    {access.error ? <Alert severity="error" action={!access.state ? <Button onClick={access.retry}>Повторить</Button> : undefined}>{access.error}</Alert> : null}
    {access.state?.warning ? <Alert severity="warning">{access.state.warning}</Alert> : null}
    {access.state ? <>
      <Typography variant="body2">Всего прав: {access.state.accesses.length}. Действуют: {access.state.accesses.filter((item) => item.enabled).length}. Через роль: {access.state.accesses.filter((item) => item.grantedViaRole).length}.</Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <ValidatedTextField label="Поиск доступа" value={query} onChange={(event) => setQuery(event.target.value)} fullWidth size="small" />
        <ValidatedTextField select label="Показать доступы" value={filter} onChange={(event) => setFilter(event.target.value)} size="small" sx={{ minWidth: 190 }}>
          <MenuItem value="all">Все</MenuItem><MenuItem value="individual">Индивидуальные</MenuItem>
          <MenuItem value="role">По роли</MenuItem><MenuItem value="absent">Не назначены</MenuItem>
        </ValidatedTextField>
      </Stack>
      {groups.length === 0 ? <Typography>Доступы не найдены</Typography> : null}
      {groups.map(([group, items]) => <DisclosureSection key={group} title={group} summary={`Прав: ${items.length}`} expanded={query.trim() ? true : undefined}>
        <Stack spacing={1}>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}  >
            <Button size="small" disabled={disabled} onClick={() => access.toggle(items.map((item) => item.code), true)}>Назначить показанные</Button>
            <Button size="small" disabled={disabled} onClick={() => access.toggle(items.map((item) => item.code), false)}>Снять показанные</Button>
          </Stack>
          {items.map((item) => <Box key={item.code} sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1 }}>
            <FormControlLabel sx={{ m: 0, alignItems: 'flex-start', '& .MuiFormControlLabel-label.Mui-disabled': { color: 'text.primary' } }} control={<Checkbox checked={item.grantedViaRole || access.selected.has(item.code)} disabled={disabled || item.grantedViaRole}
              sx={{ '&.Mui-checked.Mui-disabled': { color: 'primary.main' } }}
              onChange={(event) => access.toggle([item.code], event.target.checked)} />}
              label={<Stack spacing={0.4} sx={{ pt: 1 }}>
                <Typography variant="body2">{item.label}</Typography>
                <Typography variant="caption" color="text.secondary">Тип назначения: {item.grantedViaRole ? 'По роли · Снять право можно только сменой роли' : 'Индивидуальный доступ'}</Typography>
                {access.selected.has(item.code) !== item.grantedIndividually ? <Typography variant="caption" color="warning.dark">Несохранённое изменение: {access.selected.has(item.code) ? 'назначить индивидуально' : 'снять индивидуальное назначение'}</Typography> : null}
                <Typography variant="caption" color={item.implementationStatus === 'implemented' ? 'text.secondary' : 'warning.dark'}>Реализация: {item.implementationLabel}</Typography>
                <Typography variant="caption" color="text.secondary">Что разрешает: {item.description}</Typography>
                <Typography variant="caption" color="text.secondary">Кому назначать: {item.assignmentGuidance}</Typography>
                <Typography variant="caption" color="text.secondary">Где действует: {item.scopeDescription}</Typography>
                <Typography variant="caption" color="text.secondary">От чего зависит: {item.conditions}</Typography>
                {item.webNote ? <Typography variant="caption" color="warning.dark">{item.webNote}</Typography> : null}
              </Stack>} />
          </Box>)}
        </Stack>
      </DisclosureSection>)}
      {dirty ? <Alert severity="warning">Не сохранено: добавить {access.changes.added}, снять {access.changes.removed} индивидуальных назначений. Права роли сохранятся.</Alert> : null}
    </> : null}
  </Stack>;
};

export const UserAccessActions = ({ access }: { access: UserAccessModel }) => {
  const disabled = !access.state?.canManage || access.saving;
  const dirty = Boolean(access.changes.added + access.changes.removed);
  return <>
    <Button disabled={disabled || !dirty} onClick={access.reset}>Отменить изменения</Button>
    <Button disabled={disabled || !dirty} variant="contained" onClick={() => void access.save()}>{access.saving ? 'Сохранение…' : 'Сохранить индивидуальные доступы'}</Button>
  </>;
};
