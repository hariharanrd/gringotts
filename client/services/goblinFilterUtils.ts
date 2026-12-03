import { ApiSearchCriteria, FilterCriteria, FilterGroup, FilterRule, TransactionSearchFilter } from '../types';
import { pruneFilterTree } from '../components/FilterMenu';

const FIELD_ALIAS_MAP: Record<string, string> = {
  transaction_type: 'type',
  transactionType: 'type',
  transactionTime: 'transaction_time',
  paymentMode: 'payment_mode',
  'subCategory.name': 'subcategory.name',
  'subCategory.id': 'subcategory.id',
};

const isGroupNode = (node: ApiSearchCriteria): boolean =>
  node.type === 'group' || Array.isArray(node.children);

const isRuleNodeValid = (node: ApiSearchCriteria): boolean => {
  const cond = node.condition || '';
  if (cond === 'isEmpty' || cond === 'isNotEmpty') return Boolean(node.field);
  return Boolean(node.field) && node.value !== undefined && node.value !== null && String(node.value).trim().length > 0;
};

/** Recursively checks whether a criteria tree contains at least one valid rule. */
export const hasValidCriteriaNode = (nodes?: ApiSearchCriteria[]): boolean => {
  if (!Array.isArray(nodes)) return false;
  return nodes.some((node) => {
    if (!node) return false;
    if (isGroupNode(node)) {
      return hasValidCriteriaNode(node.children);
    }
    return isRuleNodeValid(node);
  });
};

/** Recursively finds the first valid rule node in a criteria tree. */
export const findFirstRuleNode = (nodes?: ApiSearchCriteria[]): ApiSearchCriteria | undefined => {
  if (!Array.isArray(nodes)) return undefined;
  for (const node of nodes) {
    if (!node) continue;
    if (isGroupNode(node)) {
      const nested = findFirstRuleNode(node.children);
      if (nested) return nested;
    } else if (isRuleNodeValid(node)) {
      return node;
    }
  }
  return undefined;
};

const normalizeNode = (node: ApiSearchCriteria): FilterCriteria | null => {
  if (isGroupNode(node)) {
    const children = (node.children || [])
      .map(normalizeNode)
      .filter(Boolean) as FilterCriteria[];
    if (children.length === 0) return null;
    const group: FilterGroup = {
      type: 'group',
      ...(node.operator === 'OR' || node.operator === 'AND' ? { operator: node.operator } : {}),
      children,
    };
    return group;
  }

  if (!isRuleNodeValid(node)) return null;
  const rawField = node.field || '';
  const field = FIELD_ALIAS_MAP[rawField] || rawField;
  const rule: FilterRule = {
    type: 'rule',
    ...(node.operator === 'OR' || node.operator === 'AND' ? { operator: node.operator } : {}),
    field,
    condition: node.condition || 'eq',
    value: node.value !== undefined && node.value !== null ? String(node.value) : '',
  };
  return rule;
};

const hasTypeRule = (nodes: FilterCriteria[]): boolean =>
  nodes.some((node) =>
    node.type === 'group' || 'children' in node
      ? hasTypeRule((node as FilterGroup).children || [])
      : (node as FilterRule).field === 'type'
  );

/** Converts Goblin AI search_filter into normalized FilterCriteria[] for the Transactions page. */
export const normalizeAiCriteriaToFilterTree = (filter?: TransactionSearchFilter): FilterCriteria[] => {
  const normalized = (filter?.criteria || [])
    .map(normalizeNode)
    .filter(Boolean) as FilterCriteria[];

  const targetApi = (filter?.target_api || filter?.type || '').toUpperCase();
  if (
    targetApi &&
    targetApi !== 'TRANSACTION' &&
    ['EXPENSE', 'INCOME', 'SAVING', 'REVOLVING'].includes(targetApi) &&
    !hasTypeRule(normalized)
  ) {
    normalized.unshift({
      type: 'rule',
      field: 'type',
      condition: 'eq',
      value: targetApi,
    });
  }

  return pruneFilterTree(normalized);
};

export const APPLY_GOBLIN_FILTERS_EVENT = 'gringotts-apply-filters';
