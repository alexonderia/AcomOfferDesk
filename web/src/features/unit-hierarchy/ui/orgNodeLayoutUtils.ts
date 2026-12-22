import type { UnitNode } from '@shared/api/units';
import { orgNodeLayout } from './unitHierarchyStyles';

type NodeDimensions = { cardWidth: number; childGap: number };

export const measureUnitSubtreeWidth = (unit: UnitNode, dimensions: NodeDimensions = orgNodeLayout): number => {
  const { cardWidth, childGap } = dimensions;

  if (unit.children.length === 0) {
    return cardWidth;
  }

  if (unit.children.length === 1) {
    return Math.max(cardWidth, measureUnitSubtreeWidth(unit.children[0]!, dimensions));
  }

  const childrenWidth = unit.children.reduce((total, child, index) => {
    const gap = index > 0 ? childGap : 0;
    return total + gap + measureUnitSubtreeWidth(child, dimensions);
  }, 0);

  return Math.max(cardWidth, childrenWidth);
};

export type ChildrenRowLayout = {
  childCenters: number[];
  childWidths: number[];
  rowWidth: number;
};

export const buildChildrenRowLayout = (children: UnitNode[], dimensions: NodeDimensions = orgNodeLayout): ChildrenRowLayout => {
  const childWidths = children.map((child) => measureUnitSubtreeWidth(child, dimensions));
  const rowWidth = childWidths.reduce((total, width, index) => {
    const gap = index > 0 ? dimensions.childGap : 0;
    return total + gap + width;
  }, 0);

  let offset = 0;
  const childCenters = childWidths.map((width, index) => {
    if (index > 0) {
      offset += dimensions.childGap;
    }
    const center = offset + width / 2;
    offset += width;
    return center;
  });

  return { childCenters, childWidths, rowWidth };
};
