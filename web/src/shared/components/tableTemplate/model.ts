import type { CellAlign, PaginationItem, TableTemplateColumn } from './types';
export const DEFAULT_COLUMN_WIDTH = 160;
export const FR_COLUMN_WIDTH_UNIT = 150;
export const MIN_COLUMN_WIDTH = 120;
export const MIN_NARROW_COLUMN_WIDTH = 40;
export function alignToFlex(align: CellAlign | undefined) {
    if (align === 'center') {
        return 'center';
    }
    if (align === 'right') {
        return 'flex-end';
    }
    return 'flex-start';
}
export function normalizeSearch(value: string) {
    return value.trim().toLocaleLowerCase();
}
export function getColumnMinWidth<T>(column: TableTemplateColumn<T>) {
    if (typeof column.minWidth === 'number' && Number.isFinite(column.minWidth)) {
        return Math.max(MIN_NARROW_COLUMN_WIDTH, column.minWidth);
    }
    return MIN_COLUMN_WIDTH;
}
export function parseColumnWidth(width: string | undefined, columnMinWidth: number) {
    if (!width) {
        return DEFAULT_COLUMN_WIDTH;
    }
    const normalized = width.trim().toLocaleLowerCase();
    if (normalized.endsWith('px')) {
        const parsed = Number.parseFloat(normalized.replace('px', ''));
        return Number.isFinite(parsed) ? Math.max(columnMinWidth, parsed) : DEFAULT_COLUMN_WIDTH;
    }
    if (normalized.endsWith('fr')) {
        const parsed = Number.parseFloat(normalized.replace('fr', ''));
        return Number.isFinite(parsed) ? Math.max(columnMinWidth, parsed * FR_COLUMN_WIDTH_UNIT) : DEFAULT_COLUMN_WIDTH;
    }
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? Math.max(columnMinWidth, parsed) : DEFAULT_COLUMN_WIDTH;
}
export function isStretchableColumnWidth(width: string | undefined) {
    if (!width) {
        return true;
    }
    return width.trim().toLocaleLowerCase().endsWith('fr');
}
export function valueToText(value: unknown): string {
    if (value === null || value === undefined) {
        return '';
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
        return String(value);
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (Array.isArray(value)) {
        return value.map(valueToText).join(' ');
    }
    if (typeof value === 'object') {
        return Object.values(value as Record<string, unknown>).map(valueToText).join(' ');
    }
    return '';
}
export function valueToDisplay(value: unknown) {
    const text = valueToText(value).trim();
    return text.length > 0 ? text : '-';
}
export function getSearchTextByColumn<T>(column: TableTemplateColumn<T>, row: T) {
    if (column.getSearchValue) {
        return column.getSearchValue(row);
    }
    if (column.field) {
        return valueToText(row[column.field]);
    }
    return '';
}
export function getFilterTextByColumn<T>(column: TableTemplateColumn<T>, row: T) {
    if (column.getFilterValue) {
        return column.getFilterValue(row);
    }
    return getSearchTextByColumn(column, row);
}
export function getSortValueByColumn<T>(column: TableTemplateColumn<T>, row: T) {
    if (column.getSortValue) {
        return column.getSortValue(row);
    }
    if (column.field) {
        const rawValue = row[column.field];
        if (typeof rawValue === 'string' ||
            typeof rawValue === 'number' ||
            typeof rawValue === 'boolean' ||
            rawValue instanceof Date ||
            rawValue === null ||
            rawValue === undefined) {
            return rawValue;
        }
        return valueToText(rawValue);
    }
    return getSearchTextByColumn(column, row);
}
export function getColumnSignature<T>(column: TableTemplateColumn<T>) {
    return `${column.id} ${column.header}`.toLocaleLowerCase();
}
export function getContactFieldLabel<T>(column: TableTemplateColumn<T>) {
    const signature = getColumnSignature(column);
    const id = column.id.toLocaleLowerCase();
    if (id.includes('phone') || signature.includes('phone')) {
        return 'Телефон';
    }
    if (id.includes('email') || signature.includes('email') || signature.includes('mail')) {
        return 'Почта';
    }
    return column.header;
}
export function compareSortValues(left: unknown, right: unknown) {
    if (left === right) {
        return 0;
    }
    if (left === null || left === undefined) {
        return -1;
    }
    if (right === null || right === undefined) {
        return 1;
    }
    if (left instanceof Date && right instanceof Date) {
        return left.getTime() - right.getTime();
    }
    if (typeof left === 'number' && typeof right === 'number') {
        return left - right;
    }
    if (typeof left === 'boolean' && typeof right === 'boolean') {
        return Number(left) - Number(right);
    }
    return String(left).localeCompare(String(right), 'ru', { sensitivity: 'base', numeric: true });
}
export function getColumnContentWeight<T>(column: TableTemplateColumn<T>, rows: T[]) {
    const headerLength = column.header.trim().length;
    const valuesLength = rows.reduce((maxLength, row) => {
        const value = getSearchTextByColumn(column, row);
        return Math.max(maxLength, value.trim().length);
    }, 0);
    const totalLength = Math.max(headerLength, valuesLength);
    return Math.max(8, Math.min(40, totalLength));
}
export function resolveDefaultColumnWidths<T>(columns: TableTemplateColumn<T>[], rows: T[], minTableContentWidth: number) {
    const columnMinWidths = columns.map((column) => getColumnMinWidth(column));
    const explicitWidths = columns.map((column, index) => (column.width ? parseColumnWidth(column.width, columnMinWidths[index]) : null));
    const explicitTotal = explicitWidths.reduce<number>((total, width) => total + (width ?? 0), 0);
    const autoColumnIndexes = explicitWidths
        .map((width, index) => ({ width, index }))
        .filter((item) => item.width === null)
        .map((item) => item.index);
    if (autoColumnIndexes.length === 0) {
        return explicitWidths.map((width, index) => width ?? Math.max(DEFAULT_COLUMN_WIDTH, columnMinWidths[index]));
    }
    const autoWeights = autoColumnIndexes.map((index) => getColumnContentWeight(columns[index], rows));
    const totalWeight = autoWeights.reduce<number>((sum, weight) => sum + weight, 0);
    const minAutoTotal = autoColumnIndexes.reduce<number>((sum, index) => sum + columnMinWidths[index], 0);
    const availableForAuto = Math.max(minAutoTotal, minTableContentWidth - explicitTotal);
    return columns.map((column, index) => {
        const explicitWidth = explicitWidths[index];
        if (explicitWidth !== null) {
            return explicitWidth;
        }
        const autoIndex = autoColumnIndexes.indexOf(index);
        const weight = autoWeights[autoIndex];
        const proportionalWidth = (availableForAuto * weight) / totalWeight;
        return Math.max(getColumnMinWidth(column), proportionalWidth);
    });
}
export function moveColumnOrder(columnIds: string[], fromId: string, toId: string) {
    if (fromId === toId) {
        return columnIds;
    }
    const next = [...columnIds];
    const fromIndex = next.indexOf(fromId);
    const toIndex = next.indexOf(toId);
    if (fromIndex === -1 || toIndex === -1) {
        return columnIds;
    }
    next.splice(fromIndex, 1);
    next.splice(toIndex, 0, fromId);
    return next;
}
export function getPaginationItems(currentPage: number, totalPages: number): PaginationItem[] {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, index) => index + 1);
    }
    if (currentPage <= 4) {
        return [1, 2, 3, 4, 5, 'ellipsis-right', totalPages];
    }
    if (currentPage >= totalPages - 3) {
        return [1, 'ellipsis-left', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, 'ellipsis-left', currentPage - 1, currentPage, currentPage + 1, 'ellipsis-right', totalPages];
}
