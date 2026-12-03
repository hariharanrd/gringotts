import React, { useState, useEffect, useRef } from 'react';
import { Filter, X, Plus, FolderHeart, FolderPlus } from 'lucide-react';
import { loadUserQuickFilters, saveUserQuickFilters } from '../services/quickFilters';
import { FilterCriteria, FilterRule, FilterGroup } from '../types';

export type { FilterCriteria, FilterRule, FilterGroup };

export const isFilterGroup = (node: FilterCriteria): node is FilterGroup =>
  node.type === 'group' || ('children' in node && Array.isArray(node.children));

const isValidRule = (rule: FilterRule) =>
  rule.condition === 'isEmpty' || rule.condition === 'isNotEmpty' || (rule.value ?? '').trim() !== '';

export const pruneFilterTree = (nodes: FilterCriteria[]): FilterCriteria[] => {
  const result: FilterCriteria[] = [];
  for (const node of nodes) {
    const op: 'AND' | 'OR' | undefined = result.length > 0 ? (node.operator === 'OR' ? 'OR' : 'AND') : undefined;
    if (isFilterGroup(node)) {
      const prunedChildren = pruneFilterTree(node.children || []);
      if (prunedChildren.length > 0) {
        result.push({
          type: 'group',
          ...(op ? { operator: op } : {}),
          children: prunedChildren,
        });
      }
    } else if (isValidRule(node)) {
      const cleanedRule: FilterRule = { ...node, type: 'rule' };
      if (op) {
        cleanedRule.operator = op;
      } else {
        delete cleanedRule.operator;
      }
      result.push(cleanedRule);
    }
  }
  return result;
};

export const countFilterRules = (nodes: FilterCriteria[]): number =>
  nodes.reduce((sum, node) => {
    if (isFilterGroup(node)) {
      return sum + countFilterRules(node.children || []);
    }
    return sum + 1;
  }, 0);

const cloneNode = (node: FilterCriteria): FilterCriteria =>
  isFilterGroup(node)
    ? {
        type: 'group',
        ...(node.operator ? { operator: node.operator === 'OR' ? 'OR' : 'AND' } : {}),
        children: (node.children || []).map(cloneNode),
      }
    : { ...node };

const toDraftGroup = (activeFilters: FilterCriteria[]): FilterGroup => ({
  type: 'group',
  children: activeFilters.map(cloneNode),
});

const fromDraftGroup = (group: FilterGroup): FilterCriteria[] => pruneFilterTree(group.children);

const removeNodeAtPath = (nodes: FilterCriteria[], path: number[]): FilterCriteria[] => {
  if (path.length === 0) return nodes;
  const [head, ...rest] = path;
  if (rest.length === 0) {
    return nodes.filter((_, i) => i !== head);
  }
  return nodes
    .map((node, i) => {
      if (i !== head || !isFilterGroup(node)) return node;
      const updatedChildren = removeNodeAtPath(node.children, rest);
      if (updatedChildren.length === 0) return null;
      return { ...node, children: updatedChildren };
    })
    .filter(Boolean) as FilterCriteria[];
};

export interface FilterFieldDef {
  label: string;
  value: string;
  type?: 'string' | 'number' | 'date' | 'boolean';
  options?: { label: string; value: string }[];
  fetchOptions?: (page: number, search?: string) => Promise<{ data: { label: string; value: string }[], hasMore: boolean }>;
}

const InfiniteSelect = ({ fetchOptions, value, label, onChange }: { fetchOptions: (page: number, search?: string) => Promise<{ data: { label: string; value: string }[], hasMore: boolean }>, value: string, label?: string, onChange: (val: string, label: string) => void }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [options, setOptions] = useState<{ label: string; value: string }[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const observerTarget = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownListRef = useRef<HTMLDivElement>(null);

  // Debounce search term
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset state when dropdown closes
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setDebouncedSearch('');
      setPage(0);
      setOptions([]);
      setHasMore(true);
    }
  }, [isOpen]);

  // Reset page and options when debouncedSearch changes
  useEffect(() => {
    if (!isOpen) return;
    setPage(0);
    setOptions([]);
    setHasMore(true);
  }, [debouncedSearch]);

  // Load options
  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    const loadOptions = async () => {
      setLoading(true);
      try {
        const res = await fetchOptions(page, debouncedSearch);
        if (!active) return;
        setOptions(prev => {
          const base = page === 0 ? [] : prev;
          const newOpts = res.data.filter(d => !base.find(p => p.value === d.value));
          return [...base, ...newOpts];
        });
        setHasMore(res.hasMore);
      } catch (e) {
        if (active) setHasMore(false);
      }
      setLoading(false);
    };
    loadOptions();

    return () => {
      active = false;
    };
  }, [page, debouncedSearch, isOpen]);

  // Intersection Observer bound to the scroll container
  useEffect(() => {
    if (!isOpen || !dropdownListRef.current) return;

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting && hasMore && !loading && options.length > 0) {
          setPage(p => p + 1);
        }
      },
      {
        root: dropdownListRef.current,
        threshold: 0.1
      }
    );

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => observer.disconnect();
  }, [hasMore, loading, isOpen, options.length]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const displayLabel = label || options.find(o => o.value === value)?.label || value || 'Select Value...';

  return (
    <div className="relative flex-1" ref={containerRef}>
      <button
        type="button"
        className="w-full text-left text-sm sm:text-xs px-3 py-2 sm:py-1.5 rounded-lg bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/50 outline-none dark:text-slate-200"
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="block truncate text-slate-700 dark:text-slate-200">{displayLabel}</span>
      </button>
      {isOpen && (
        <div className="absolute z-[60] w-full mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg flex flex-col max-h-56">
          <div className="p-2 border-b border-slate-100 dark:border-slate-700/50">
            <input
              type="text"
              className="w-full text-xs px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 focus:ring-1 focus:ring-cyan-500 outline-none dark:text-slate-200"
              placeholder="Search..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              autoFocus
            />
          </div>
          <div
            ref={dropdownListRef}
            className="overflow-y-auto flex-1 max-h-40"
          >
            <div
              className="px-3 py-2 text-sm sm:text-xs hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer text-slate-500 dark:text-slate-400"
              onClick={() => { onChange('', ''); setIsOpen(false); }}
            >
              Select Value...
            </div>
            {options.map(opt => (
              <div
                key={opt.value}
                className={`px-3 py-2 text-sm sm:text-xs hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer ${
                  opt.value === value
                    ? 'bg-cyan-500/10 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 font-semibold'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
                onClick={() => { onChange(opt.value, opt.label); setIsOpen(false); }}
              >
                {opt.label}
              </div>
            ))}
            {options.length === 0 && !loading && (
              <div className="px-3 py-4 text-xs text-slate-400 text-center italic">No results found</div>
            )}
            {loading && <div className="px-3 py-2 text-xs text-slate-400 text-center">Loading...</div>}
            <div ref={observerTarget} className="h-1" />
          </div>
        </div>
      )}
    </div>
  );
};

interface FilterMenuProps {
  activeFilters: FilterCriteria[];
  onApplyFilters: (filters: FilterCriteria[]) => void;
  availableFields: FilterFieldDef[];
  tab?: string;
  onQuickFilterSaved?: () => void;
}

export const FilterChips: React.FC<{
  activeFilters: FilterCriteria[];
  availableFields: FilterFieldDef[];
  onRemoveFilter: (index: number) => void;
  onUpdateFilters?: (filters: FilterCriteria[]) => void;
}> = ({ activeFilters, availableFields, onRemoveFilter, onUpdateFilters }) => {
  const getFieldLabel = (val: string) => availableFields.find(f => f.value === val)?.label || val;
  const getConditionLabel = (cond: string, type: string) => {
    switch (cond) {
      case 'eq': return 'equals';
      case 'ne': return 'not equals';
      case 'like': return 'contains';
      case 'notLike': return 'not contains';
      case 'gt': return type === 'number' ? 'greater than' : 'after';
      case 'ge': return type === 'number' ? 'greater than or equal to' : 'on or after';
      case 'lt': return type === 'number' ? 'lesser than' : 'before';
      case 'le': return type === 'number' ? 'lesser than or equal to' : 'on or before';
      case 'isEmpty': return 'is empty';
      case 'isNotEmpty': return 'is not empty';
      default: return cond;
    }
  };

  if (activeFilters.length === 0) return null;

  const handleRemovePath = (path: number[]) => {
    if (onUpdateFilters) {
      onUpdateFilters(pruneFilterTree(removeNodeAtPath(activeFilters, path)));
    } else if (path.length === 1) {
      onRemoveFilter(path[0]);
    }
  };

  const renderOperatorBadge = (op: 'AND' | 'OR', key: string) => (
    <span
      key={key}
      className={`px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider ${
        op === 'OR'
          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20'
          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
      }`}
    >
      {op}
    </span>
  );

  const renderNodes = (nodes: FilterCriteria[], basePath: number[]): React.ReactNode => (
    <>
      {nodes.map((node, idx) => {
        const currentPath = [...basePath, idx];
        const op: 'AND' | 'OR' = node.operator === 'OR' ? 'OR' : 'AND';
        return (
          <React.Fragment key={currentPath.join('-')}>
            {idx > 0 && renderOperatorBadge(op, `op-${currentPath.join('-')}`)}
            {isFilterGroup(node) ? (
              <div className="flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-xl border bg-violet-500/5 border-violet-500/25">
                <span className="text-[11px] font-black text-slate-400 dark:text-slate-500">(</span>
                {renderNodes(node.children, currentPath)}
                <span className="text-[11px] font-black text-slate-400 dark:text-slate-500">)</span>
              </div>
            ) : (() => {
              const fieldDef = availableFields.find(f => f.value === node.field);
              const type = fieldDef?.type || 'string';
              const isUnary = node.condition === 'isEmpty' || node.condition === 'isNotEmpty';
              return (
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl text-[11px] font-bold text-slate-600 dark:text-slate-300 shadow-sm animate-in fade-in zoom-in-95">
                  <span className="text-slate-400 uppercase tracking-tighter text-[9px]">{getFieldLabel(node.field)}</span>
                  <span className="text-slate-400 dark:text-slate-500 lowercase font-medium">{getConditionLabel(node.condition, type)}</span>
                  {!isUnary && (
                    <span className="text-cyan-600 dark:text-cyan-400 truncate max-w-[120px]" title={node.value}>"{node.label || node.value}"</span>
                  )}
                  <button
                    onClick={() => handleRemovePath(currentPath)}
                    className="ml-1 -mr-1 text-slate-400 hover:text-rose-500 transition-colors p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Remove filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })()}
          </React.Fragment>
        );
      })}
    </>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {renderNodes(activeFilters, [])}
    </div>
  );
};

const MAX_NESTING_DEPTH = 3;

export const FilterMenu: React.FC<FilterMenuProps> = ({ activeFilters, onApplyFilters, availableFields, tab, onQuickFilterSaved }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [draftGroup, setDraftGroup] = useState<FilterGroup>(() => toDraftGroup(activeFilters));
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [isSavingQf, setIsSavingQf] = useState(false);
  const [qfName, setQfName] = useState('');

  const createDefaultRule = (): FilterRule => {
    const defaultField = availableFields[0];
    const defaultCondition = defaultField ? getAvailableConditions(defaultField)[0].value : 'eq';
    return {
      type: 'rule',
      field: defaultField?.value || 'description',
      condition: defaultCondition,
      value: '',
    };
  };

  const handleSaveQuickFilter = async () => {
    if (!qfName.trim() || !tab) return;
    try {
      const existing = loadUserQuickFilters(tab);
      const newQf = {
        id: `user-${Date.now()}`,
        label: qfName.trim(),
        tab,
        isSystem: false,
        filters: fromDraftGroup(draftGroup)
      };
      await saveUserQuickFilters(tab, [...existing, newQf]);
      setIsSavingQf(false);
      setQfName('');
      window.dispatchEvent(new CustomEvent('quick-filters-changed'));
      if (onQuickFilterSaved) {
        onQuickFilterSaved();
      }
    } catch (err) {
      console.error("Failed to save quick filter", err);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleOpen = () => {
    setDraftGroup(toDraftGroup(activeFilters));
    setIsSavingQf(false);
    setQfName('');
    setIsOpen(true);
  };

  const updateGroupAtPath = (group: FilterGroup, path: number[], updater: (target: FilterGroup) => FilterGroup): FilterGroup => {
    if (path.length === 0) {
      return updater(group);
    }
    const [head, ...rest] = path;
    return {
      ...group,
      children: group.children.map((child, idx) => {
        if (idx !== head || !isFilterGroup(child)) return child;
        return updateGroupAtPath(child, rest, updater);
      }),
    };
  };

  const addRuleToGroup = (groupPath: number[]) => {
    if (availableFields.length === 0) return;
    setDraftGroup(prev =>
      updateGroupAtPath(prev, groupPath, target => ({
        ...target,
        children: [...target.children, createDefaultRule()],
      }))
    );
  };

  const addSubGroup = (groupPath: number[]) => {
    if (availableFields.length === 0) return;
    setDraftGroup(prev =>
      updateGroupAtPath(prev, groupPath, target => ({
        ...target,
        children: [
          ...target.children,
          {
            type: 'group',
            ...(target.children.length > 0 ? { operator: 'AND' as const } : {}),
            children: [createDefaultRule()],
          },
        ],
      }))
    );
  };

  const toggleChildOperator = (groupPath: number[], childIdx: number) => {
    setDraftGroup(prev =>
      updateGroupAtPath(prev, groupPath, target => ({
        ...target,
        children: target.children.map((child, idx) => {
          if (idx !== childIdx) return child;
          const nextOp: 'AND' | 'OR' = child.operator === 'OR' ? 'AND' : 'OR';
          return { ...child, operator: nextOp };
        }),
      }))
    );
  };

  const updateRuleInGroup = (groupPath: number[], ruleIdx: number, key: keyof FilterRule, val: string, label?: string) => {
    setDraftGroup(prev =>
      updateGroupAtPath(prev, groupPath, target => ({
        ...target,
        children: target.children.map((child, idx) => {
          if (idx !== ruleIdx || isFilterGroup(child)) return child;
          const updated: FilterRule = { ...child, [key]: val };

          if (key === 'field') {
            const fieldDef = availableFields.find(x => x.value === val);
            const conditions = getAvailableConditions(fieldDef);
            if (!conditions.find(c => c.value === child.condition)) {
              updated.condition = conditions[0].value;
            }
            updated.value = '';
            delete updated.label;
          }

          if (key === 'condition' && (val === 'isEmpty' || val === 'isNotEmpty')) {
            updated.value = '';
            delete updated.label;
          }

          if (label !== undefined) {
            updated.label = label;
          } else if (key === 'value' && !label) {
            delete updated.label;
          }

          return updated;
        }),
      }))
    );
  };

  const removeChildInGroup = (groupPath: number[], childIdx: number) => {
    setDraftGroup(prev =>
      updateGroupAtPath(prev, groupPath, target => ({
        ...target,
        children: target.children.filter((_, idx) => idx !== childIdx),
      }))
    );
  };

  const apply = () => {
    onApplyFilters(fromDraftGroup(draftGroup));
    setIsOpen(false);
  };

  const clear = () => {
    setDraftGroup({ type: 'group', operator: 'AND', children: [] });
    onApplyFilters([]);
    setIsOpen(false);
  };

  const getAvailableConditions = (fieldDef?: FilterFieldDef) => {
    const emptyConditions = [
      { value: 'isEmpty', label: 'is empty' },
      { value: 'isNotEmpty', label: 'is not empty' }
    ];

    if (!fieldDef) return [{ value: 'eq', label: 'equals' }, { value: 'ne', label: 'not equals' }, ...emptyConditions];

    if (fieldDef.type === 'boolean') {
      return [{ value: 'eq', label: 'equals' }, ...emptyConditions];
    }

    if (fieldDef.options || fieldDef.fetchOptions) {
      return [
        { value: 'eq', label: 'equals' },
        { value: 'ne', label: 'not equals' },
        ...emptyConditions
      ];
    }

    switch (fieldDef.type) {
      case 'number':
        return [
          { value: 'eq', label: 'equals' },
          { value: 'ne', label: 'not equals' },
          { value: 'gt', label: 'greater than' },
          { value: 'ge', label: 'greater than or equal to' },
          { value: 'lt', label: 'lesser than' },
          { value: 'le', label: 'lesser than or equal to' },
          ...emptyConditions
        ];
      case 'date':
        return [
          { value: 'eq', label: 'equals' },
          { value: 'ne', label: 'not equals' },
          { value: 'gt', label: 'after' },
          { value: 'ge', label: 'on or after' },
          { value: 'lt', label: 'before' },
          { value: 'le', label: 'on or before' },
          ...emptyConditions
        ];
      case 'string':
      default:
        return [
          { value: 'eq', label: 'equals' },
          { value: 'ne', label: 'not equals' },
          { value: 'like', label: 'contains' },
          { value: 'notLike', label: 'not contains' },
          ...emptyConditions
        ];
    }
  };

  const activeRuleCount = countFilterRules(activeFilters);
  const hasValidDraftRules = countFilterRules(fromDraftGroup(draftGroup)) > 0;

  const renderGroupEditor = (group: FilterGroup, groupPath: number[], depth: number): React.ReactNode => {
    const isRoot = depth === 0;

    return (
      <div
        className={
          isRoot
            ? 'space-y-3'
            : 'p-3 rounded-2xl border-l-4 border border-violet-500/25 border-l-violet-500 bg-slate-50/70 dark:bg-slate-900/50 space-y-3'
        }
      >
        {!isRoot && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-violet-600 dark:text-violet-400">
              Group
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => addRuleToGroup(groupPath)}
                className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 hover:bg-cyan-500/20 rounded-lg uppercase tracking-wider transition-colors"
              >
                <Plus className="w-3 h-3" /> Rule
              </button>
              {depth < MAX_NESTING_DEPTH && (
                <button
                  type="button"
                  onClick={() => addSubGroup(groupPath)}
                  className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-violet-600 dark:text-violet-400 bg-violet-500/10 hover:bg-violet-500/20 rounded-lg uppercase tracking-wider transition-colors"
                >
                  <FolderPlus className="w-3 h-3" /> Group
                </button>
              )}
              <button
                type="button"
                onClick={() => removeChildInGroup(groupPath.slice(0, -1), groupPath[groupPath.length - 1])}
                className="p-1 text-rose-400 hover:text-white hover:bg-rose-500 rounded-lg transition-colors"
                aria-label="Remove group"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {group.children.map((child, index) => {
            const childOp: 'AND' | 'OR' = child.operator === 'OR' ? 'OR' : 'AND';
            const isOr = childOp === 'OR';
            return (
            <React.Fragment key={index}>
              {index > 0 && (
                <div className="flex items-center gap-2 px-1">
                  <div className="h-px flex-1 bg-slate-200/70 dark:bg-slate-700/50" />
                  <button
                    type="button"
                    onClick={() => toggleChildOperator(groupPath, index)}
                    title="Click to toggle AND / OR"
                    className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full transition-all cursor-pointer active:scale-95 ${
                      isOr
                        ? 'bg-amber-500 text-white shadow-sm hover:bg-amber-600'
                        : 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/25'
                    }`}
                  >
                    {childOp}
                  </button>
                  <div className="h-px flex-1 bg-slate-200/70 dark:bg-slate-700/50" />
                </div>
              )}

              {isFilterGroup(child) ? (
                renderGroupEditor(child, [...groupPath, index], depth + 1)
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-2 items-center bg-slate-50/50 dark:bg-slate-900/40 p-4 sm:p-3 rounded-2xl sm:rounded-xl border border-slate-200/50 dark:border-slate-800/50 relative group">
                  <div className="sm:col-span-4">
                    <label className="sm:hidden text-[10px] font-bold text-slate-400 uppercase mb-1 block">Field</label>
                    <select
                      className="w-full text-sm sm:text-xs px-3 py-2.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/30 outline-none dark:text-slate-200 transition-all cursor-pointer font-medium"
                      value={child.field}
                      onChange={e => updateRuleInGroup(groupPath, index, 'field', e.target.value)}
                    >
                      {availableFields.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="sm:hidden text-[10px] font-bold text-slate-400 uppercase mb-1 block">Condition</label>
                    <select
                      className="w-full text-sm sm:text-xs px-3 py-2.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/30 outline-none dark:text-slate-200 transition-all cursor-pointer"
                      value={child.condition}
                      onChange={e => updateRuleInGroup(groupPath, index, 'condition', e.target.value)}
                    >
                      {getAvailableConditions(availableFields.find(f => f.value === child.field)).map(c => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="sm:hidden text-[10px] font-bold text-slate-400 uppercase mb-1 block">Value</label>
                    {(() => {
                      if (child.condition === 'isEmpty' || child.condition === 'isNotEmpty') {
                        return (
                          <div className="w-full text-xs px-3 py-2 sm:py-1.5 rounded-xl bg-slate-100/70 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700/80 text-slate-400 dark:text-slate-500 italic select-none flex items-center justify-between">
                            <span>No value needed</span>
                            <span className="text-[10px] font-semibold uppercase tracking-wider not-italic text-cyan-600 dark:text-cyan-400/80 bg-cyan-50 dark:bg-cyan-950/40 px-2 py-0.5 rounded-md">
                              {child.condition === 'isEmpty' ? 'Empty' : 'Not Empty'}
                            </span>
                          </div>
                        );
                      }

                      const fieldDef = availableFields.find(f => f.value === child.field);

                      if (fieldDef?.fetchOptions && (child.condition === 'eq' || child.condition === 'ne')) {
                        return (
                          <InfiniteSelect
                            key={child.field}
                            fetchOptions={fieldDef.fetchOptions}
                            value={child.value}
                            label={child.label}
                            onChange={(val, label) => updateRuleInGroup(groupPath, index, 'value', val, label)}
                          />
                        );
                      }

                      if (fieldDef?.options && (child.condition === 'eq' || child.condition === 'ne' || fieldDef.type === 'boolean')) {
                        return (
                          <select
                            className="w-full text-sm sm:text-xs px-3 py-2.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/30 outline-none dark:text-slate-200 transition-all cursor-pointer"
                            value={child.value}
                            onChange={e => {
                              const label = e.target.options[e.target.selectedIndex].text;
                              updateRuleInGroup(groupPath, index, 'value', e.target.value, label === 'Select Value...' ? '' : label);
                            }}
                          >
                            <option value="">Select Value...</option>
                            {fieldDef.options.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        );
                      }

                      if (fieldDef?.type === 'boolean') {
                        return (
                          <select
                            className="w-full text-sm sm:text-xs px-3 py-2.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/30 outline-none dark:text-slate-200 transition-all cursor-pointer"
                            value={child.value}
                            onChange={e => updateRuleInGroup(groupPath, index, 'value', e.target.value)}
                          >
                            <option value="">Select Value...</option>
                            <option value="true">True</option>
                            <option value="false">False</option>
                          </select>
                        );
                      }

                      return (
                        <input
                          type={fieldDef?.type === 'date' ? 'date' : 'text'}
                          className="w-full text-sm sm:text-xs px-3 py-2.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 border shadow-sm border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-cyan-500/30 outline-none dark:text-slate-200 transition-all placeholder:text-slate-400"
                          value={child.value}
                          onChange={e => updateRuleInGroup(groupPath, index, 'value', e.target.value)}
                          placeholder="Type value..."
                        />
                      );
                    })()}
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      onClick={() => removeChildInGroup(groupPath, index)}
                      className="p-2 text-rose-400 hover:text-white hover:bg-rose-500 rounded-xl transition-all sm:opacity-0 group-hover:opacity-100 focus:opacity-100"
                      aria-label="Remove filter rule"
                    >
                      <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </React.Fragment>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <div className="flex items-center bg-slate-100 dark:bg-slate-800/85 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
        <button
          onClick={isOpen ? () => setIsOpen(false) : handleOpen}
          className={`flex items-center justify-center gap-1.5 p-1.5 rounded-lg transition-all text-xs font-bold whitespace-nowrap ${
            activeRuleCount > 0
              ? 'bg-cyan-500 text-white shadow-sm hover:bg-cyan-600'
              : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-700 shadow-none'
          }`}
          title="Filters"
        >
          <Filter className={`w-4 h-4 ${activeRuleCount > 0 ? 'text-white' : 'text-cyan-500'}`} />
          <span className="hidden sm:inline">Filters</span>
          {activeRuleCount > 0 && (
            <span className={`text-[9px] font-extrabold rounded-full px-1.5 py-0.5 min-w-[16px] h-4 flex items-center justify-center shadow-sm ${
              activeRuleCount > 0 ? 'bg-white text-cyan-600' : 'bg-cyan-500 text-white'
            }`}>
              {activeRuleCount}
            </span>
          )}
        </button>
      </div>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-40 sm:hidden animate-in fade-in"
            onClick={() => setIsOpen(false)}
          />

          <div className="fixed sm:absolute sm:right-0 bottom-0 sm:bottom-auto sm:top-full left-0 sm:left-auto w-full sm:w-[640px] sm:mt-2 bg-white dark:bg-slate-800 border-t sm:border border-slate-200 dark:border-slate-700/80 rounded-t-2xl sm:rounded-2xl shadow-2xl z-50 p-4 sm:p-6 flex flex-col max-h-[85vh] sm:max-h-[600px] animate-in slide-in-from-bottom-4 sm:slide-in-from-top-2">
            <div className="flex justify-between items-center mb-6 pb-2 border-b border-slate-100 dark:border-slate-700/50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-500">
                  <Filter className="w-4 h-4" />
                </div>
                <h3 className="text-base font-black text-slate-800 dark:text-slate-200 uppercase tracking-tight">Advanced Filters</h3>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="p-2 -mr-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                aria-label="Close filters"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 mb-6 pr-1 min-h-[150px]">
              {draftGroup.children.length > 0 ? (
                renderGroupEditor(draftGroup, [], 0)
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800/50 animate-in fade-in zoom-in-95">
                  <div className="p-3 rounded-full bg-slate-100 dark:bg-slate-800 mb-3">
                    <Filter className="w-6 h-6 opacity-40" />
                  </div>
                  <p className="text-sm font-medium">No filters added yet.</p>
                  <p className="text-xs text-slate-400 mt-1">Add rules or nested groups to narrow down your results.</p>
                  <div className="flex items-center gap-2 mt-4">
                    <button
                      onClick={() => addRuleToGroup([])}
                      className="px-4 py-2 text-xs font-bold text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 hover:bg-cyan-500/20 rounded-xl transition-colors uppercase tracking-widest"
                    >
                      Add Rule
                    </button>
                    <button
                      onClick={() => addSubGroup([])}
                      className="px-4 py-2 text-xs font-bold text-violet-600 dark:text-violet-400 bg-violet-500/10 hover:bg-violet-500/20 rounded-xl transition-colors uppercase tracking-widest"
                    >
                      Add Group
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isSavingQf ? (
              <div className="flex flex-col sm:flex-row items-center gap-3 pt-6 border-t border-slate-100 dark:border-slate-700/50 mt-auto animate-in slide-in-from-bottom-2">
                <input
                  type="text"
                  placeholder="Quick Filter Name..."
                  value={qfName}
                  onChange={e => setQfName(e.target.value)}
                  className="w-full sm:flex-1 text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-cyan-500/30 dark:text-slate-200 font-medium"
                  maxLength={25}
                  autoFocus
                />
                <div className="flex gap-3 justify-end w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => { setIsSavingQf(false); setQfName(''); }}
                    className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 uppercase tracking-widest"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveQuickFilter}
                    disabled={!qfName.trim()}
                    className="px-6 py-2 text-xs font-bold bg-cyan-500 text-white rounded-xl shadow-lg shadow-cyan-500/20 hover:bg-cyan-600 disabled:opacity-50 transition-all uppercase tracking-widest"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3 pt-6 border-t border-slate-100 dark:border-slate-700/50 mt-auto justify-between items-center">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => addRuleToGroup([])}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 py-2.5 px-2.5 sm:px-3 text-xs font-bold text-cyan-600 bg-cyan-500/10 hover:bg-cyan-500/20 dark:text-cyan-400 rounded-xl transition-all uppercase tracking-wider sm:tracking-widest active:scale-95 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" /> Add Rule
                  </button>
                  <button
                    type="button"
                    onClick={() => addSubGroup([])}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 py-2.5 px-2.5 sm:px-3 text-xs font-bold text-violet-600 bg-violet-500/10 hover:bg-violet-500/20 dark:text-violet-400 rounded-xl transition-all uppercase tracking-wider sm:tracking-widest active:scale-95 whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5 shrink-0" /> Add Group
                  </button>
                  {tab && hasValidDraftRules && (
                    <button
                      type="button"
                      onClick={() => setIsSavingQf(true)}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 py-2.5 px-2.5 sm:px-3 text-xs font-bold text-rose-600 bg-rose-500/10 hover:bg-rose-500/20 dark:text-rose-400 rounded-xl transition-all uppercase tracking-wider sm:tracking-widest active:scale-95 whitespace-nowrap"
                    >
                      <FolderHeart className="w-3.5 h-3.5 shrink-0" /> Save Filter
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 sm:ml-auto w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={clear}
                    className="flex-1 sm:flex-none px-3 py-2.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors uppercase tracking-widest text-center"
                  >
                    Clear All
                  </button>
                  <button
                    type="button"
                    onClick={apply}
                    className="flex-[2] sm:flex-none px-5 py-2.5 text-xs font-bold bg-gradient-to-r from-cyan-600 to-blue-600 text-white rounded-xl hover:from-cyan-500 hover:to-blue-500 transition-all shadow-lg shadow-cyan-500/20 active:scale-95 uppercase tracking-widest text-center"
                  >
                    Apply Filters
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};