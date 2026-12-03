import React, { useState, useEffect, useRef } from 'react';
import { personalizationSync } from '../services/personalizationSync';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { Transaction, TransactionType, Category, SubCategory, Item, CreditCard, Saving, Revolving, InvestmentGoal, Expense, Income, TransactionGroup, Loan } from '../types';
import { PAYMENT_MODES, SAVING_DIRECTIONS, REVOLVING_DIRECTIONS, REVOLVING_STATUSES, IMPORTED_OPTIONS } from '../constants';
import {
  Landmark,
  TrendingDown,
  TrendingUp,
  PiggyBank,
  RefreshCw,
  PlusCircle,
  Pencil,
  Trash2,
  Columns,
  ChevronDown,
  ListChecks,
  ArrowUp,
  ArrowDown,
  Download,
  Upload,
  Rows2,
  Rows4,
  Calendar as CalendarIcon,
  List,
  FolderClosed,
  Clock
} from 'lucide-react';
import { useToast } from '../components/ToastContext';
import Pagination from '../components/Pagination';
import { CustomSelect } from '../components/CustomSelect';
import { TableSkeleton } from '../components/Skeleton';
import { FilterMenu, FilterCriteria, FilterChips, FilterFieldDef } from '../components/FilterMenu';
import { APPLY_GOBLIN_FILTERS_EVENT } from '../services/goblinFilterUtils';
import { QuickFilterBar } from '../components/QuickFilterBar';
import ConfirmationDialog from '../components/ConfirmationDialog';
import CategoryIcon from '../components/CategoryIcon';
import ExportModal from '../components/ExportModal';
import { TransactionsCalendar } from '../components/TransactionsCalendar';

interface TransactionsProps {
  onEdit: (transaction: Transaction) => void;
  onAdd: (defaultType?: TransactionType, defaultDate?: Date) => void;
  refreshTrigger: number;
}

type TabType = 'all' | 'expense' | 'income' | 'saving' | 'revolving';

const TABS: { id: TabType; label: string; icon: any; color: string }[] = [
  { id: 'all', label: 'All Transactions', icon: Landmark, color: 'from-slate-500 to-slate-600' },
  { id: 'expense', label: 'Expenses', icon: TrendingDown, color: 'from-rose-500 to-pink-600' },
  { id: 'income', label: 'Incomes', icon: TrendingUp, color: 'from-emerald-500 to-teal-600' },
  { id: 'saving', label: 'Savings', icon: PiggyBank, color: 'from-violet-500 to-purple-600' },
  { id: 'revolving', label: 'Revolving', icon: RefreshCw, color: 'from-blue-500 to-cyan-600' },
];

type BulkField = 'category' | 'subcategory' | 'item' | 'notes' | 'payment_mode' | 'is_in' | 'is_give' | 'closed' | 'credit_card' | 'funding_goal' | 'funding_loan' | 'group';

type ColumnKey = 'date' | 'created_at' | 'description' | 'category' | 'subcategory' | 'item' | 'amount' | 'type' | 'payment_mode' | 'is_in' | 'is_give' | 'closed' | 'notes' | 'group';

const ALL_COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'created_at', label: 'Created At' },
  { key: 'description', label: 'Description' },
  { key: 'type', label: 'Type' },
  { key: 'category', label: 'Category' },
  { key: 'subcategory', label: 'Sub Category' },
  { key: 'item', label: 'Item' },
  { key: 'payment_mode', label: 'Payment Mode' },
  { key: 'is_in', label: 'In/Out' },
  { key: 'is_give', label: 'Give/Receive' },
  { key: 'closed', label: 'Status' },
  { key: 'notes', label: 'Notes' },
  { key: 'group', label: 'Group' },
  { key: 'amount', label: 'Amount' },
];

const selectClass = "px-3 py-2 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 rounded-xl text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500/40 transition-all";

const Transactions: React.FC<TransactionsProps> = ({ onEdit, onAdd, refreshTrigger }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const currentTab = (searchParams.get('type') as TabType) || 'all';
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortDirection, setSortDirection] = useState<'ASC' | 'DESC'>('DESC');
  const [sortBy, setSortBy] = useState<'transactionTime' | 'createdAt'>(() => {
    return (localStorage.getItem('gringotts_transaction_sort_by') as 'transactionTime' | 'createdAt') || 'transactionTime';
  });
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem('gringotts_transaction_pagesize')) || 10);
  const [displayMode, setDisplayMode] = useState<'list' | 'calendar'>('list');
  const [viewMode, setViewMode] = useState<'relaxed' | 'compact'>(() => (localStorage.getItem('gringotts_transaction_viewmode') as 'relaxed' | 'compact') || 'relaxed');
  const [editingCell, setEditingCell] = useState<{ id: number; field: string } | null>(null);
  const [editValue, setEditValue] = useState<any>(null);
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [activeSubcategories, setActiveSubcategories] = useState<SubCategory[]>([]);
  const [activeItems, setActiveItems] = useState<Item[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [filters, setFilters] = useState<FilterCriteria[]>(() => {
    const fromUrl = searchParams.get('filters');
    if (fromUrl) {
      try {
        return JSON.parse(decodeURIComponent(fromUrl));
      } catch (e) {
        console.error("Failed to parse filters from URL", e);
      }
    }
    const saved = localStorage.getItem('gringotts_transaction_filters');
    return saved ? JSON.parse(saved) : [];
  });
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Column visibility
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(() => {
    const saved = localStorage.getItem(`gringotts_columns_${currentTab}`);
    if (saved) {
      try {
        return new Set(JSON.parse(saved));
      } catch (e) {
        return new Set(['date', 'description', 'amount']);
      }
    }
    return new Set(['date', 'description', 'amount']);
  });
  const [isColumnChooserOpen, setIsColumnChooserOpen] = useState(false);
  const columnDropdownRef = useRef<HTMLDivElement>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);
  const [isTabMenuOpen, setIsTabMenuOpen] = useState(false);

  // Bulk update state
  const [bulkField, setBulkField] = useState<BulkField | ''>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [subCategories, setSubCategories] = useState<SubCategory[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [bulkCategoryId, setBulkCategoryId] = useState<number | ''>('');
  const [bulkSubCategoryId, setBulkSubCategoryId] = useState<number | ''>('');
  const [bulkItemId, setBulkItemId] = useState<number | ''>('');
  const [bulkNotes, setBulkNotes] = useState('');
  const [bulkPaymentMode, setBulkPaymentMode] = useState('');
  const [bulkIsIn, setBulkIsIn] = useState(true);
  const [bulkIsGive, setBulkIsGive] = useState(true);
  const [bulkClosed, setBulkClosed] = useState(false);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [bulkCreditCardId, setBulkCreditCardId] = useState<number | ''>('');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [isBulkEditDialogOpen, setIsBulkEditDialogOpen] = useState(false);
  const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
  const [bulkFundingGoalId, setBulkFundingGoalId] = useState<number | ''>('');
  const [goals, setGoals] = useState<InvestmentGoal[]>([]);
  const [bulkFundingLoanId, setBulkFundingLoanId] = useState<number | ''>('');
  const [loans, setLoans] = useState<Loan[]>([]);
  const [bulkGroups, setBulkGroups] = useState<TransactionGroup[]>([]);
  const [bulkGroupId, setBulkGroupId] = useState<number | ''>('');

  const getAvailableBalance = (g: InvestmentGoal) => {
    if (g.goal_type === 'ONE_TIME') {
      return g.current_amount - (g.total_funded ?? 0);
    }
    return g.current_amount;
  };

  const getAvailableLoanBalance = (l: Loan) => {
    return Math.max(l.available_to_fund ?? (l.principal_amount - (l.total_funded ?? 0)), 0);
  };



  // Set default columns based on tab or load from memory
  useEffect(() => {
    const saved = localStorage.getItem(`gringotts_columns_${currentTab}`);
    if (saved) {
      try {
        setVisibleColumns(new Set(JSON.parse(saved)));
      } catch (e) {
        // Fallback to defaults
        setDefaultColumns();
      }
    } else {
      setDefaultColumns();
    }
    setCurrentPage(1);
  }, [currentTab]);

  const setDefaultColumns = () => {
    const cols = new Set<ColumnKey>(['date', 'description', 'category', 'amount']);
    if (currentTab === 'all') cols.add('type');
    if (currentTab === 'expense') cols.add('payment_mode');
    if (currentTab === 'saving') cols.add('is_in');
    if (currentTab === 'revolving') {
      cols.add('is_give');
      cols.add('closed');
    }
    setVisibleColumns(cols);
  };

  const fetchTransactions = async (page: number, currentFilters: FilterCriteria[] = []) => {
    setIsLoading(true);

    try {
      let response;
      switch (currentTab) {
        case 'expense': response = await api.getExpenses(page, currentFilters, sortDirection, pageSize, sortBy); break;
        case 'income': response = await api.getIncomes(page, currentFilters, sortDirection, pageSize, sortBy); break;
        case 'saving': response = await api.getSavings(page, currentFilters, sortDirection, pageSize, sortBy); break;
        case 'revolving': response = await api.getRevolvings(page, currentFilters, sortDirection, pageSize, sortBy); break;
        default: response = await api.getTransactions(page, currentFilters, sortDirection, pageSize, sortBy); break;
      }
      setTransactions(response.data);
      setTotalPages(Math.ceil(response.total_count / pageSize));
      setHasMore(response.has_more);
    } catch (error: any) {
      console.error("Failed to fetch transactions:", error);
      showToast(error.message || "Failed to fetch transactions.", 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    localStorage.setItem('gringotts_transaction_pagesize', String(newSize));
    setCurrentPage(1);
  };

  const handleViewModeChange = (newMode: 'relaxed' | 'compact') => {
    setViewMode(newMode);
    localStorage.setItem('gringotts_transaction_viewmode', newMode);
  };

  const startEditingCell = async (t: Transaction, field: string) => {
    setEditingCell({ id: t.id, field });
    let val: any = (t as any)[field];
    if (field === 'category') {
      val = t.category?.id || '';
      if (allCategories.length === 0) {
        api.getCategories().then(setAllCategories).catch(() => {});
      }
    } else if (field === 'subcategory') {
      val = t.subcategory?.id || '';
      if (t.category?.id) {
        api.getSubCategories(t.category.id).then(setActiveSubcategories).catch(() => {});
      } else {
        setActiveSubcategories([]);
      }
    } else if (field === 'item') {
      val = (t as any).item?.id || '';
      if (t.subcategory?.id) {
        api.getItems(t.subcategory.id).then(setActiveItems).catch(() => {});
      } else {
        setActiveItems([]);
      }
    } else if (field === 'transaction_time') {
      val = t.transaction_time.substring(0, 10);
    }
    setEditValue(val);
  };

  const saveEditingCell = async (t: Transaction, field: string, valueToSave: any) => {
    let isChanged = false;
    let payloadValue = valueToSave;

    if (field === 'category') {
      const currentId = t.category?.id;
      const nextId = valueToSave ? Number(valueToSave) : null;
      isChanged = currentId !== nextId;
      payloadValue = nextId ? { id: nextId } : null;
    } else if (field === 'subcategory') {
      const currentId = t.subcategory?.id;
      const nextId = valueToSave ? Number(valueToSave) : null;
      isChanged = currentId !== nextId;
      payloadValue = nextId ? { id: nextId } : null;
    } else if (field === 'item') {
      const currentId = (t as any).item?.id;
      const nextId = valueToSave ? Number(valueToSave) : null;
      isChanged = currentId !== nextId;
      payloadValue = nextId ? { id: nextId } : null;
    } else if (field === 'transaction_time') {
      const currentDateStr = t.transaction_time.substring(0, 10);
      isChanged = currentDateStr !== valueToSave;
      const timePart = t.transaction_time.includes('T') ? t.transaction_time.split('T')[1] : '00:00:00';
      payloadValue = `${valueToSave}T${timePart}`;
    } else {
      isChanged = (t as any)[field] !== valueToSave;
      payloadValue = valueToSave;
    }

    setEditingCell(null);

    if (!isChanged) return;

    try {
      const updatedData = { ...t, [field]: payloadValue };
      let response;
      switch (t.type) {
        case TransactionType.EXPENSE:
          response = await api.updateExpense(updatedData as Expense);
          break;
        case TransactionType.INCOME:
          response = await api.updateIncome(updatedData as Income);
          break;
        case TransactionType.SAVING:
          response = await api.updateSaving(updatedData as Saving);
          break;
        case TransactionType.REVOLVING:
          response = await api.updateRevolving(updatedData as Revolving);
          break;
      }
      showToast('Transaction updated successfully!', 'success');
      setTransactions(prev => prev.map(item => item.id === t.id ? { ...item, ...response } : item));
    } catch (error: any) {
      showToast(error.message || 'Failed to update transaction', 'error');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, t: Transaction, field: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEditingCell(t, field, editValue);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingCell(null);
    }
  };

  useEffect(() => {
    fetchTransactions(currentPage, filters);
    setSelectedIds(new Set());
  }, [currentPage, filters, refreshTrigger, currentTab, sortDirection, sortBy, pageSize]);

  const updateFilters = (newFilters: FilterCriteria[]) => {
    setFilters(newFilters);
    const value = JSON.stringify(newFilters);
    localStorage.setItem('gringotts_transaction_filters', value);
    personalizationSync.save('FILTERS', 'TRANSACTION', value);
  };

  useEffect(() => {
    const handleApplyGoblinFilters = (event: Event) => {
      const customEvent = event as CustomEvent<{ filters?: FilterCriteria[] }>;
      if (Array.isArray(customEvent.detail?.filters)) {
        updateFilters(customEvent.detail.filters);
        setCurrentPage(1);
      }
    };
    window.addEventListener(APPLY_GOBLIN_FILTERS_EVENT, handleApplyGoblinFilters);
    return () => window.removeEventListener(APPLY_GOBLIN_FILTERS_EVENT, handleApplyGoblinFilters);
  }, []);

  // Click outside handlers
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (tabMenuRef.current && !tabMenuRef.current.contains(event.target as Node)) {
        setIsTabMenuOpen(false);
      }
      if (columnDropdownRef.current && !columnDropdownRef.current.contains(event.target as Node)) {
        setIsColumnChooserOpen(false);
      }
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target as Node)) {
        setIsSortMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load categories for bulk
  useEffect(() => {
    if (bulkField === 'category' || bulkField === 'subcategory' || bulkField === 'item') {
      const typeMap: Record<TabType, TransactionType | undefined> = {
        all: undefined,
        expense: TransactionType.EXPENSE,
        income: TransactionType.INCOME,
        saving: TransactionType.SAVING,
        revolving: TransactionType.REVOLVING
      };
      api.getCategories(typeMap[currentTab]).then(setCategories).catch(() => { });
    }
  }, [bulkField, currentTab]);

  useEffect(() => {
    if (isBulkEditDialogOpen && bulkField === 'funding_goal' && goals.length === 0) {
      api.getGoals().then(res => setGoals(res.data)).catch(() => { });
    }
  }, [isBulkEditDialogOpen, bulkField, goals.length]);

  useEffect(() => {
    if (isBulkEditDialogOpen && bulkField === 'funding_loan' && loans.length === 0) {
      api.getLoans().then(res => setLoans(res.data.filter(l => !l.is_closed))).catch(() => { });
    }
  }, [isBulkEditDialogOpen, bulkField, loans.length]);

  useEffect(() => {
    if (isBulkEditDialogOpen && bulkField === 'group' && bulkGroups.length === 0) {
      api.getTransactionGroups().then(res => setBulkGroups(res.data.filter(g => g.status === 'ACTIVE'))).catch(() => { });
    }
  }, [isBulkEditDialogOpen, bulkField, bulkGroups.length]);

  useEffect(() => {
    if (bulkCategoryId !== '') {
      api.getSubCategories(bulkCategoryId as number).then(setSubCategories).catch(() => { });
    } else {
      setSubCategories([]);
    }
  }, [bulkCategoryId]);

  useEffect(() => {
    if (bulkSubCategoryId !== '') {
      api.getItems(bulkSubCategoryId as number).then(setItems).catch(() => { });
    } else {
      setItems([]);
    }
  }, [bulkSubCategoryId]);

  const handleTabChange = (tab: TabType) => {
    setSearchParams({ type: tab });
    setIsTabMenuOpen(false);
    setIsSelectionMode(false);
    setSelectedIds(new Set());
  };

  const toggleColumn = (key: ColumnKey) => {
    setVisibleColumns(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      
      const value = JSON.stringify(Array.from(next));
      localStorage.setItem(`gringotts_columns_${currentTab}`, value);
      personalizationSync.save('COLUMNS', currentTab.toUpperCase(), value);
      
      return next;
    });
  };

  const getSelectedTxTypes = () => {
    const types = new Set<string>();
    transactions.forEach(t => {
      if (selectedIds.has(t.id)) {
        types.add(t.type);
      }
    });
    return Array.from(types);
  };

  const getFilteredBulkGroups = () => {
    return bulkGroups.filter(g => {
      if (currentTab === 'expense') return g.allows_expense !== false;
      if (currentTab === 'income') return g.allows_income !== false;
      if (currentTab === 'saving') return g.allows_saving !== false;
      if (currentTab === 'revolving') return g.allows_revolving !== false;
      
      const selectedTypes = getSelectedTxTypes();
      if (selectedTypes.includes('EXPENSE') && g.allows_expense === false) return false;
      if (selectedTypes.includes('INCOME') && g.allows_income === false) return false;
      if (selectedTypes.includes('SAVING') && g.allows_saving === false) return false;
      if (selectedTypes.includes('REVOLVING') && g.allows_revolving === false) return false;
      return true;
    });
  };

  const handleBulkUpdate = async () => {
    if (selectedIds.size === 0 || !bulkField) return;
    setBulkLoading(true);
    try {
      const fields: Record<string, unknown> = {};
      if (bulkField === 'category') fields['category_id'] = bulkCategoryId;
      if (bulkField === 'subcategory') fields['subcategory_id'] = bulkSubCategoryId;
      if (bulkField === 'item') fields['item_id'] = bulkItemId;
      if (bulkField === 'notes') fields['notes'] = bulkNotes;
      if (bulkField === 'payment_mode') fields['payment_mode'] = bulkPaymentMode;
      if (bulkField === 'is_in') fields['is_in'] = bulkIsIn;
      if (bulkField === 'is_give') fields['is_give'] = bulkIsGive;
      if (bulkField === 'closed') fields['closed'] = bulkClosed;
      if (bulkField === 'credit_card') fields['credit_card'] = { id: bulkCreditCardId };
      if (bulkField === 'funding_goal') fields['funding_goal_id'] = bulkFundingGoalId === '' ? null : bulkFundingGoalId;
      if (bulkField === 'funding_loan') fields['funding_loan_id'] = bulkFundingLoanId === '' ? null : bulkFundingLoanId;
      if (bulkField === 'group') fields['group'] = bulkGroupId === '' ? null : { id: bulkGroupId };

      await api.bulkUpdate(Array.from(selectedIds), fields);
      showToast(`Updated ${bulkField.replace('_', ' ')} for ${selectedIds.size} transaction(s)`, 'success');
      setSelectedIds(new Set());
      setBulkField('');
      setBulkFundingGoalId('');
      setBulkFundingLoanId('');
      setBulkGroupId('');
      setIsBulkEditDialogOpen(false);
      fetchTransactions(currentPage, filters);
    } catch (error: any) {
      showToast(error.message || 'Failed to bulk update.', 'error');
    } finally {
      setBulkLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (deletingId === null) return;
    try {
      await api.deleteTransaction(deletingId);
      showToast('Transaction deleted successfully!', 'success');
      fetchTransactions(currentPage, filters);
    } catch (error: any) {
      showToast(error.message || 'Failed to delete transaction.', 'error');
    } finally {
      setIsDeleteDialogOpen(false);
      setDeletingId(null);
    }
  };

  const confirmBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setBulkLoading(true);
    try {
      await api.bulkDelete(Array.from(selectedIds));
      showToast(`Deleted ${selectedIds.size} transaction(s) successfully!`, 'success');
      setSelectedIds(new Set());
      fetchTransactions(currentPage, filters);
    } catch (error: any) {
      showToast(error.message || 'Failed to delete transactions.', 'error');
    } finally {
      setBulkLoading(false);
      setIsBulkDeleteDialogOpen(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === transactions.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(transactions.map(t => t.id)));
  };

  const activeTabInfo = TABS.find(t => t.id === currentTab) || TABS[0];
  const cellPadding = viewMode === 'compact' ? 'py-1.5 px-3' : 'p-4';

  const pageTotal = transactions.reduce((acc, t) => {
    const val = t.value;
    if (t.type === TransactionType.INCOME) return acc + val;
    if (t.type === TransactionType.EXPENSE) return acc - val;
    if (t.type === TransactionType.SAVING) return (t as Saving).is_in ? acc + val : acc - val;
    if (t.type === TransactionType.REVOLVING) return (t as Revolving).is_give ? acc - val : acc + val;
    return acc;
  }, 0);

  const getAmountColor = (t: Transaction) => {
    if (t.type === 'INCOME') return 'text-emerald-500 dark:text-emerald-400';
    if (t.type === 'EXPENSE') return 'text-rose-500 dark:text-rose-400';
    if (t.type === 'SAVING') {
      return (t as any).is_in ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400';
    }
    if (t.type === 'REVOLVING') {
      return (t as any).is_give ? 'text-rose-500 dark:text-rose-400' : 'text-emerald-500 dark:text-emerald-400';
    }
    return 'text-slate-700 dark:text-slate-300';
  };

  const getAmountSign = (t: Transaction) => {
    if (t.type === 'INCOME') return '+';
    if (t.type === 'EXPENSE') return '-';
    if (t.type === 'SAVING') return (t as any).is_in ? '+' : '-';
    if (t.type === 'REVOLVING') return (t as any).is_give ? '-' : '+';
    return '';
  };

  const getAvailableFields = (): FilterFieldDef[] => {
    const baseFields: FilterFieldDef[] = [
      { label: 'Date', value: 'transaction_time', type: 'date' },
      { label: 'Created Date', value: 'createdAt', type: 'date' },
      { label: 'Description', value: 'description', type: 'string' },
      { label: 'Amount', value: 'value', type: 'number' },
      { label: 'Reference No', value: 'referenceNo', type: 'string' },
      {
        label: 'Category', value: 'category.id', type: 'number',
        fetchOptions: async (page, search) => {
          const type = currentTab !== 'all' ? currentTab.toUpperCase() : undefined;
          const res = await api.getCategoriesPaginated(page, type, search);
          return { data: res.data.map(c => ({ label: c.name, value: c.id.toString() })), hasMore: res.has_more };
        }
      },
      {
        label: 'Sub-Category', value: 'subcategory.id', type: 'number',
        fetchOptions: async (page, search) => {
          const type = currentTab !== 'all' ? currentTab.toUpperCase() : undefined;
          const res = await api.getAllSubCategoriesPaginated(page, type, search);
          return { data: res.data.map(sc => ({ label: sc.name, value: sc.id.toString() })), hasMore: res.has_more };
        }
      },
      {
        label: 'Item', value: 'item.id', type: 'number',
        fetchOptions: async (page, search) => {
          const type = currentTab !== 'all' ? currentTab.toUpperCase() : undefined;
          const res = await api.getAllItemsPaginated(page, type, search);
          return { data: res.data.map(i => ({ label: i.name, value: i.id.toString() })), hasMore: res.has_more };
        }
      },
      { label: 'Notes', value: 'notes', type: 'string' },
    ];

    if (currentTab === 'all') {
      baseFields.unshift({
        label: 'Type', value: 'type', type: 'string',
        options: [
          { label: 'Expense', value: TransactionType.EXPENSE },
          { label: 'Income', value: TransactionType.INCOME },
          { label: 'Saving', value: TransactionType.SAVING },
          { label: 'Revolving', value: TransactionType.REVOLVING },
        ]
      });
    }

    baseFields.push({
      label: 'Payment Mode', value: 'payment_mode', type: 'string',
      options: PAYMENT_MODES
    });
    baseFields.push({
      label: 'Credit Card', value: 'credit_card.id', type: 'number',
      fetchOptions: async (_page, search) => {
        const res = await api.getCreditCards();
        const data = res.data.map(c => ({ label: c.nickname, value: c.id!.toString() }));
        const filtered = search ? data.filter(d => d.label.toLowerCase().includes(search.toLowerCase())) : data;
        return { data: filtered, hasMore: false };
      }
    });
    baseFields.push({
      label: 'Group', value: 'group.id', type: 'number',
      fetchOptions: async (_page, search) => {
        const res = await api.getTransactionGroups();
        const data = res.data.map(g => ({ label: g.name, value: g.id.toString() }));
        const filtered = search ? data.filter(d => d.label.toLowerCase().includes(search.toLowerCase())) : data;
        return { data: filtered, hasMore: false };
      }
    });
    baseFields.push({
      label: 'Investment Goal', value: 'funding_goal.id', type: 'number',
      fetchOptions: async (_page, search) => {
        const res = await api.getGoals();
        const data = res.data.map(g => ({ label: g.name, value: g.id!.toString() }));
        const filtered = search ? data.filter(d => d.label.toLowerCase().includes(search.toLowerCase())) : data;
        return { data: filtered, hasMore: false };
      }
    });
    baseFields.push({
      label: 'Funding Loan', value: 'funding_loan.id', type: 'number',
      fetchOptions: async (_page, search) => {
        const res = await api.getLoans();
        const data = res.data.map(l => ({ label: l.name, value: l.id!.toString() }));
        const filtered = search ? data.filter(d => d.label.toLowerCase().includes(search.toLowerCase())) : data;
        return { data: filtered, hasMore: false };
      }
    });
    baseFields.push({
      label: 'Repayment Loan', value: 'loan.id', type: 'number',
      fetchOptions: async (_page, search) => {
        const res = await api.getLoans();
        const data = res.data.map(l => ({ label: l.name, value: l.id!.toString() }));
        const filtered = search ? data.filter(d => d.label.toLowerCase().includes(search.toLowerCase())) : data;
        return { data: filtered, hasMore: false };
      }
    });
    baseFields.push({
      label: 'Loan Payment Type', value: 'loan_payment_type', type: 'string',
      options: [
        { label: 'EMI', value: 'EMI' },
        { label: 'Part Payment', value: 'PART_PAYMENT' },
      ]
    });
    baseFields.push({
      label: 'Include in Budget', value: 'include_in_budget', type: 'boolean',
      options: [
        { label: 'Yes', value: 'true' },
        { label: 'No', value: 'false' },
      ]
    });
    baseFields.push({
      label: 'Created By', value: 'created_by', type: 'string',
      options: [
        { label: 'Manual (User)', value: 'USER' },
        { label: 'Scheduled', value: 'SCHEDULE' },
      ]
    });
    baseFields.push({ label: 'Schedule ID', value: 'schedule_id', type: 'number' });
    baseFields.push({
      label: 'Imported', value: 'imported', type: 'boolean',
      options: IMPORTED_OPTIONS
    });

    if (currentTab === 'saving') {
      baseFields.push({ label: 'Direction', value: 'is_in', type: 'boolean', options: SAVING_DIRECTIONS });
    } else if (currentTab === 'revolving') {
      baseFields.push({ label: 'Direction', value: 'is_give', type: 'boolean', options: REVOLVING_DIRECTIONS });
      baseFields.push({ label: 'Status', value: 'closed', type: 'boolean', options: REVOLVING_STATUSES });
    }
    return baseFields;
  };

  const handleRowClick = (e: React.MouseEvent, transaction: Transaction) => {
    if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('input') || (e.target as HTMLElement).closest('select') || (e.target as HTMLElement).closest('[data-spot-edit="true"]')) return;

    if (isSelectionMode || selectedIds.size > 0) {
      const next = new Set(selectedIds);
      if (next.has(transaction.id)) next.delete(transaction.id);
      else next.add(transaction.id);
      setSelectedIds(next);
      return;
    }

    navigate(`/transaction/${transaction.id}?type=${transaction.type}`);
  };

  if (isLoading && transactions.length === 0) return <div className="space-y-6"><TableSkeleton rows={8} /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 sm:gap-4 w-full justify-between">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          {/* Dropdown Tab Selector */}
          <div className={`relative grow sm:grow-0 sm:min-w-[200px] ${selectedIds.size > 0 ? 'hidden sm:block' : ''}`} ref={tabMenuRef}>
            <button
              onClick={() => setIsTabMenuOpen(!isTabMenuOpen)}
              className={`w-full flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 shadow-sm hover:shadow-md transition-all ${isTabMenuOpen ? 'ring-2 ring-cyan-500/20 border-cyan-500/50' : ''}`}
            >
              <div className={`p-1.5 rounded-lg bg-gradient-to-br ${activeTabInfo.color} shadow-lg shadow-slate-500/10`}>
                <activeTabInfo.icon className="w-4 h-4 text-white" />
              </div>
              <div className="text-left pr-6">
                <p className="text-[9px] text-slate-400 dark:text-slate-500 uppercase tracking-widest font-bold">Viewing</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white">{activeTabInfo.label}</p>
              </div>
              <ChevronDown className={`absolute right-3 w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 transition-transform ${isTabMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {isTabMenuOpen && (
              <div className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-2xl shadow-2xl z-50 py-2 p-1 overflow-hidden backdrop-blur-xl bg-white/90 dark:bg-slate-900/90 animate-in fade-in slide-in-from-top-2">
                {TABS.map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors ${currentTab === tab.id ? 'bg-slate-100 dark:bg-slate-800 text-cyan-600 dark:text-cyan-400' : 'text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'}`}
                  >
                    <tab.icon className={`w-4 h-4 ${currentTab === tab.id ? 'text-cyan-500' : 'text-slate-400'}`} />
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => onAdd(currentTab === 'all' ? undefined : (currentTab.toUpperCase() as any))}
            className={`flex items-center justify-center gap-1.5 text-white py-2 px-3.5 rounded-xl transition-all font-bold text-xs shrink-0 shadow-lg ${selectedIds.size > 0 ? 'hidden sm:flex' : ''}`}
            style={{
              background: `linear-gradient(to right, var(--theme-gradient-from), var(--theme-gradient-to))`,
              boxShadow: `0 8px 12px -3px rgba(var(--theme-accent-rgb), 0.15), 0 3px 4px -4px rgba(var(--theme-accent-rgb), 0.15)`
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.filter = 'brightness(1.1)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.filter = 'none';
            }}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>

          {/* Bulk Actions */}
          {selectedIds.size > 0 && (
            <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 p-1.5 sm:p-2 bg-cyan-500/5 dark:bg-cyan-500/10 border border-cyan-500/20 rounded-2xl animate-in fade-in slide-in-from-left-4 w-full sm:w-auto">
              <span className="text-xs font-bold text-cyan-600 dark:text-cyan-400 px-2 sm:px-3 uppercase tracking-tight shrink-0">
                {selectedIds.size} Selected
              </span>
              <div className="flex items-center gap-1.5 sm:gap-2 grow sm:grow-0 justify-end sm:justify-start">
                <button
                  onClick={() => setIsBulkEditDialogOpen(true)}
                  className="px-3 sm:px-4 py-2 bg-cyan-600 text-white text-xs font-bold rounded-xl shadow-lg shadow-cyan-600/20 hover:bg-cyan-500 transition-all uppercase tracking-widest text-center"
                >
                  Edit
                </button>
                <button
                  onClick={() => setIsBulkDeleteDialogOpen(true)}
                  className="px-3 sm:px-4 py-2 bg-rose-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-rose-500/20 hover:bg-rose-400 transition-all uppercase tracking-widest text-center"
                >
                  Delete
                </button>
              </div>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="text-[10px] text-slate-400 hover:text-slate-600 px-1 sm:px-2 uppercase font-bold tracking-tighter shrink-0"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
        {/* Right Section Tools */}
        <div className="flex items-center justify-start sm:justify-start w-full sm:w-auto gap-2 sm:gap-3">
          {/* Display Mode Toggle */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800/85 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
            <button
              onClick={() => setDisplayMode('list')}
              className={`p-1.5 rounded-lg transition-all ${displayMode === 'list' ? 'bg-white dark:bg-slate-700 text-cyan-600 dark:text-cyan-400 shadow-sm' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
              title="List View"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              onClick={() => setDisplayMode('calendar')}
              className={`p-1.5 rounded-lg transition-all ${displayMode === 'calendar' ? 'bg-white dark:bg-slate-700 text-cyan-600 dark:text-cyan-400 shadow-sm' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
              title="Calendar View"
            >
              <CalendarIcon className="w-4 h-4" />
            </button>
          </div>

          {/* View Mode Toggle (Wide Screen Only) */}
          {displayMode === 'list' && (
            <div className="hidden lg:flex items-center bg-slate-100 dark:bg-slate-800/85 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
              <button
                onClick={() => handleViewModeChange('relaxed')}
                className={`p-1.5 rounded-lg transition-all ${viewMode === 'relaxed' ? 'bg-white dark:bg-slate-700 text-cyan-600 dark:text-cyan-400 shadow-sm' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
                title="Relaxed View"
              >
                <Rows2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleViewModeChange('compact')}
                className={`p-1.5 rounded-lg transition-all ${viewMode === 'compact' ? 'bg-white dark:bg-slate-700 text-cyan-600 dark:text-cyan-400 shadow-sm' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
                title="Compact View"
              >
                <Rows4 className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Filter button */}
          <FilterMenu
            activeFilters={filters}
            availableFields={getAvailableFields()}
            onApplyFilters={(f) => { updateFilters(f); setCurrentPage(1); }}
            tab={currentTab}
          />

          {/* Action Utilities Group */}
          {displayMode === 'list' && (
            <div className="flex items-center bg-slate-100 dark:bg-slate-800/85 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
              {/* Sort Control Group */}
              <div className="flex items-center" ref={sortMenuRef}>
                <button
                  onClick={() => {
                    setSortDirection(prev => prev === 'ASC' ? 'DESC' : 'ASC');
                    setCurrentPage(1);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-all group"
                  title={`Sort by ${sortBy === 'createdAt' ? 'Created Time' : 'Transaction Date'}: ${sortDirection === 'DESC' ? 'Newest First' : 'Oldest First'}`}
                >
                  {sortDirection === 'DESC' ? (
                    <ArrowDown className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
                  ) : (
                    <ArrowUp className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
                  )}
                </button>

                <div className="relative">
                  <button
                    onClick={() => setIsSortMenuOpen(!isSortMenuOpen)}
                    className={`flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      isSortMenuOpen ? 'bg-white dark:bg-slate-700 text-cyan-500' : 'text-slate-500 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-700'
                    }`}
                    title="Change Sort Field"
                  >
                    <span>{sortBy === 'createdAt' ? 'Created Time' : 'Tx Date'}</span>
                    <ChevronDown className={`w-3 h-3 transition-transform ${isSortMenuOpen ? 'rotate-180 text-cyan-500' : ''}`} />
                  </button>

                  {isSortMenuOpen && (
                    <div className="absolute left-0 mt-2 w-52 glass rounded-2xl shadow-2xl py-2 z-50 border border-slate-200 dark:border-slate-800">
                      <p className="px-3 pb-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Sort Field</p>
                      <div className="px-1 space-y-0.5">
                        <button
                          onClick={() => {
                            setSortBy('transactionTime');
                            localStorage.setItem('gringotts_transaction_sort_by', 'transactionTime');
                            setIsSortMenuOpen(false);
                            setCurrentPage(1);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                            sortBy === 'transactionTime'
                              ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <CalendarIcon className="w-3.5 h-3.5" />
                            <span>Transaction Date</span>
                          </div>
                          {sortBy === 'transactionTime' && <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />}
                        </button>
                        <button
                          onClick={() => {
                            setSortBy('createdAt');
                            localStorage.setItem('gringotts_transaction_sort_by', 'createdAt');
                            setIsSortMenuOpen(false);
                            setCurrentPage(1);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                            sortBy === 'createdAt'
                              ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Created Time</span>
                          </div>
                          {sortBy === 'createdAt' && <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />}
                        </button>
                      </div>

                      <div className="my-1.5 border-t border-slate-100 dark:border-slate-800/80" />

                      <p className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Direction</p>
                      <div className="px-1 space-y-0.5">
                        <button
                          onClick={() => {
                            setSortDirection('DESC');
                            setIsSortMenuOpen(false);
                            setCurrentPage(1);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                            sortDirection === 'DESC'
                              ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <ArrowDown className="w-3.5 h-3.5" />
                            <span>Newest First (Desc)</span>
                          </div>
                          {sortDirection === 'DESC' && <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />}
                        </button>
                        <button
                          onClick={() => {
                            setSortDirection('ASC');
                            setIsSortMenuOpen(false);
                            setCurrentPage(1);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                            sortDirection === 'ASC'
                              ? 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <ArrowUp className="w-3.5 h-3.5" />
                            <span>Oldest First (Asc)</span>
                          </div>
                          {sortDirection === 'ASC' && <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Column Chooser Dropdown */}
              <div className="relative hidden lg:block" ref={columnDropdownRef}>
                <button
                  onClick={() => setIsColumnChooserOpen(!isColumnChooserOpen)}
                  className={`p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-all ${isColumnChooserOpen ? 'bg-white dark:bg-slate-700' : 'hover:bg-white dark:hover:bg-slate-700'}`}
                  title="Toggle Columns"
                >
                  <Columns className="w-4 h-4 text-cyan-500" />
                </button>
                {isColumnChooserOpen && (
                  <div className="absolute right-0 mt-2 w-56 glass rounded-2xl shadow-2xl py-3 z-50 border border-slate-200 dark:border-slate-800">
                    <p className="px-4 pb-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Toggle Columns</p>
                    <div className="max-h-64 overflow-y-auto px-1">
                      {ALL_COLUMNS.map(col => (
                        <label key={col.key} className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors">
                          <input
                            type="checkbox"
                            checked={visibleColumns.has(col.key)}
                            onChange={() => toggleColumn(col.key)}
                            className="w-4 h-4 rounded accent-cyan-500"
                          />
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{col.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Export View Button */}
              <button
                onClick={() => setIsExportModalOpen(true)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-all group"
                title="Export View"
              >
                <Upload className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
              </button>

              {/* Selection Mode Button (Mobile Only) */}
              {currentTab !== 'all' && (
                <button
                  onClick={() => {
                    const newMode = !isSelectionMode;
                    setIsSelectionMode(newMode);
                    if (!newMode) setSelectedIds(new Set());
                  }}
                  className={`lg:hidden p-1.5 rounded-lg transition-all ${isSelectionMode ? 'bg-cyan-500 text-white shadow-sm' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-700'}`}
                  title="Select Mode"
                >
                  <ListChecks className={`w-4 h-4 ${isSelectionMode ? 'text-white' : 'text-cyan-500'}`} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <QuickFilterBar
        tab={currentTab}
        activeFilters={filters}
        onApply={(f) => {
          updateFilters(f);
          setCurrentPage(1);
        }}
      />

      {filters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-1.5 px-3 bg-slate-50/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800/50 animate-in fade-in slide-in-from-top-1">
          <FilterChips
            activeFilters={filters}
            availableFields={getAvailableFields()}
            onRemoveFilter={(idx) => {
              const newFilters = filters.filter((_, i) => i !== idx);
              updateFilters(newFilters);
              setCurrentPage(1);
            }}
            onUpdateFilters={(newFilters) => {
              updateFilters(newFilters);
              setCurrentPage(1);
            }}
          />
          <button
            onClick={() => { updateFilters([]); setCurrentPage(1); }}
            className="ml-auto text-[10px] font-black text-rose-500 uppercase tracking-widest px-3 py-1.5 hover:bg-rose-500/10 rounded-lg transition-colors whitespace-nowrap"
          >
            Clear All
          </button>
        </div>
      )}

      {displayMode === 'calendar' ? (
        <TransactionsCalendar 
          onTransactionClick={(t) => handleRowClick({ target: document.createElement('div') } as any, t)} 
          onAddTransaction={(date) => onAdd(currentTab === 'all' ? undefined : (currentTab.toUpperCase() as any), date)}
          filters={filters}
          currentTab={currentTab}
        />
      ) : (
      <>
      <div className="glass overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800/50">
        {/* Desktop View: Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="group border-b border-slate-100 dark:border-slate-800/50 bg-slate-50/50 dark:bg-slate-900/50">
                <th className={`transition-all duration-300 overflow-hidden ${currentTab !== 'all' && (isSelectionMode || selectedIds.size > 0) ? 'w-14 opacity-100' : 'w-0 opacity-0'}`}>
                  {currentTab !== 'all' && (
                    <div className={`flex justify-center items-center w-14 ${viewMode === 'compact' ? 'py-1.5' : 'p-4'}`}>
                      <input type="checkbox" checked={selectedIds.size === transactions.length && transactions.length > 0} onChange={toggleSelectAll} className="w-4 h-4 rounded accent-cyan-500 cursor-pointer" />
                    </div>
                  )}
                </th>
                {visibleColumns.has('date') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Date</th>}
                {visibleColumns.has('created_at') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Created At</th>}
                {visibleColumns.has('description') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Description</th>}
                {visibleColumns.has('type') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Type</th>}
                {visibleColumns.has('category') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Category</th>}
                {visibleColumns.has('subcategory') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Sub-Cat</th>}
                {visibleColumns.has('item') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Item</th>}
                {visibleColumns.has('payment_mode') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Payment</th>}
                {visibleColumns.has('is_in') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>In/Out</th>}
                {visibleColumns.has('is_give') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Give/Recv</th>}
                {visibleColumns.has('closed') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Status</th>}
                {visibleColumns.has('notes') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Notes</th>}
                {visibleColumns.has('group') && <th className={`${cellPadding} text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Group</th>}
                {visibleColumns.has('amount') && <th className={`${cellPadding} text-right text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Amount</th>}
                <th className={`${cellPadding} text-right text-[11px] font-bold text-slate-400 uppercase tracking-widest`}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/20">
              {transactions.map(t => {
                const isDateEditing = editingCell?.id === t.id && editingCell?.field === 'transaction_time';
                const isDescEditing = editingCell?.id === t.id && editingCell?.field === 'description';
                const isCategoryEditing = editingCell?.id === t.id && editingCell?.field === 'category';
                const isSubcategoryEditing = editingCell?.id === t.id && editingCell?.field === 'subcategory';
                const isItemEditing = editingCell?.id === t.id && editingCell?.field === 'item';
                const isPaymentModeEditing = editingCell?.id === t.id && editingCell?.field === 'payment_mode';
                const isNotesEditing = editingCell?.id === t.id && editingCell?.field === 'notes';
                const isAmountEditing = editingCell?.id === t.id && editingCell?.field === 'value';
                const isInEditing = editingCell?.id === t.id && editingCell?.field === 'is_in';
                const isGiveEditing = editingCell?.id === t.id && editingCell?.field === 'is_give';
                const isClosedEditing = editingCell?.id === t.id && editingCell?.field === 'closed';

                return (
                  <tr
                    key={t.id}
                    onClick={(e) => handleRowClick(e, t)}
                    className={`group hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors cursor-pointer ${selectedIds.has(t.id) ? 'bg-cyan-500/5' : ''}`}
                  >
                    <td className={`transition-all duration-300 overflow-hidden ${currentTab !== 'all' && (isSelectionMode || selectedIds.size > 0) ? 'w-14' : (currentTab !== 'all' ? 'w-0 group-hover:w-14' : 'w-0')}`}>
                      {currentTab !== 'all' && (
                        <div className={`flex justify-center items-center w-14 ${viewMode === 'compact' ? 'py-1.5' : 'p-4'} transition-opacity duration-300 ${isSelectionMode || selectedIds.size > 0 ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                          <input type="checkbox" checked={selectedIds.has(t.id)} onChange={() => {
                            const next = new Set(selectedIds);
                            if (next.has(t.id)) next.delete(t.id); else next.add(t.id);
                            setSelectedIds(next);
                          }} className="w-4 h-4 rounded accent-cyan-500 cursor-pointer" />
                        </div>
                      )}
                    </td>
                    {visibleColumns.has('date') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {isDateEditing ? (
                          <input
                            type="date"
                            value={editValue || ''}
                            onChange={e => setEditValue(e.target.value)}
                            onBlur={() => saveEditingCell(t, 'transaction_time', editValue)}
                            onKeyDown={e => handleKeyDown(e, t, 'transaction_time')}
                            className="px-2 py-0.5 border border-cyan-500/50 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-cyan-500 max-w-[120px]"
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full"
                          >
                            <div className={viewMode === 'compact' ? 'flex items-baseline gap-1.5' : ''}>
                              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">{new Date(t.transaction_time).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</p>
                              <p className={`text-[10px] text-slate-400 font-medium ${viewMode === 'compact' ? 'opacity-80' : 'block'}`}>#{t.id}</p>
                            </div>
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'transaction_time'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity ml-1.5 shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('created_at') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        <div className={viewMode === 'compact' ? 'flex items-baseline gap-1.5' : ''}>
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            {t.createdAt ? new Date(t.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                          </p>
                          <p className={`text-[10px] text-slate-400 font-medium ${viewMode === 'compact' ? 'opacity-80' : 'block'}`}>
                            {t.createdAt ? new Date(t.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}
                          </p>
                        </div>
                      </td>
                    )}
                    {visibleColumns.has('description') && (
                      <td className={`${cellPadding} min-w-[200px]`}>
                        {isDescEditing ? (
                          <input
                            type="text"
                            value={editValue || ''}
                            onChange={e => setEditValue(e.target.value)}
                            onBlur={() => saveEditingCell(t, 'description', editValue)}
                            onKeyDown={e => handleKeyDown(e, t, 'description')}
                            className="px-2 py-0.5 border border-cyan-500/50 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-cyan-500 w-full"
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full"
                          >
                            <div className={`flex items-center ${viewMode === 'compact' ? 'gap-2' : 'gap-3'} min-w-0 flex-1`}>
                              <CategoryIcon category={t.category} className={viewMode === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                              <div className="flex flex-col min-w-0 flex-1">
                                <span className={`font-semibold text-slate-800 dark:text-slate-200 line-clamp-1 ${viewMode === 'compact' ? 'text-xs' : 'text-sm'}`}>{t.description}</span>
                                {(t.funding_goal || t.funding_loan || (t.group && !visibleColumns.has('group'))) && (
                                  <div className={`flex flex-wrap items-center gap-1.5 ${viewMode === 'compact' ? 'mt-0' : 'mt-0.5'}`}>
                                    {t.funding_goal && (
                                      <span className={`px-2 py-0.5 bg-violet-500/10 text-violet-500 dark:bg-violet-500/20 dark:text-violet-400 rounded-md flex items-center gap-1 border border-violet-500/20 ${viewMode === 'compact' ? 'text-[8px] font-black' : 'text-[9px] font-black'}`}>
                                        <span>{t.funding_goal.icon || '🎯'}</span>
                                        <span>{t.funding_goal.name}</span>
                                      </span>
                                    )}
                                    {t.funding_loan && (
                                      <span className={`px-2 py-0.5 bg-cyan-500/10 text-cyan-600 dark:bg-cyan-500/20 dark:text-cyan-400 rounded-md flex items-center gap-1 border border-cyan-500/20 ${viewMode === 'compact' ? 'text-[8px] font-black' : 'text-[9px] font-black'}`}>
                                        <span>🏛️</span>
                                        <span>{t.funding_loan.name}</span>
                                      </span>
                                    )}
                                    {t.group && !visibleColumns.has('group') && (
                                      <span
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          navigate(`/groups/${t.group.id}`);
                                        }}
                                        className={`px-2 py-0.5 rounded-md flex items-center gap-1 text-white hover:opacity-80 transition-opacity cursor-pointer shrink-0 ${viewMode === 'compact' ? 'text-[8px] font-black' : 'text-[9px] font-black'}`}
                                        style={{ backgroundColor: t.group.color || '#06b6d4' }}
                                      >
                                        <FolderClosed className="w-2.5 h-2.5" />
                                        <span>{t.group.name}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'description'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity ml-1.5 shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('type') && (
                      <td className={cellPadding}>
                        <span className={`text-[10px] font-bold px-2 py-1 rounded-lg uppercase tracking-wider ${t.type === 'EXPENSE' ? 'bg-rose-500/10 text-rose-500' :
                          t.type === 'INCOME' ? 'bg-emerald-500/10 text-emerald-500' :
                            t.type === 'SAVING' ? 'bg-violet-500/10 text-violet-500' :
                              'bg-blue-500/10 text-blue-500'
                          }`}>
                          {t.type}
                        </span>
                      </td>
                    )}
                    {visibleColumns.has('category') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {isCategoryEditing ? (
                          <CustomSelect
                            value={editValue}
                            onChange={val => {
                              setEditValue(val);
                              saveEditingCell(t, 'category', val);
                            }}
                            options={allCategories
                              .filter(c => c.type === t.type)
                              .map(c => ({ value: c.id, label: c.name }))}
                            placeholder="Select Category…"
                            onBlur={() => saveEditingCell(t, 'category', editValue)}
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                          >
                            {t.category ? (
                              <span className="text-xs font-medium text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md truncate">{t.category.name}</span>
                            ) : (
                              <span className="text-xs text-slate-400 italic">None</span>
                            )}
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'category'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('subcategory') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {isSubcategoryEditing ? (
                          <CustomSelect
                            value={editValue}
                            onChange={val => {
                              setEditValue(val);
                              saveEditingCell(t, 'subcategory', val);
                            }}
                            options={activeSubcategories.map(s => ({ value: s.id, label: s.name }))}
                            placeholder="Select Subcategory…"
                            onBlur={() => saveEditingCell(t, 'subcategory', editValue)}
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                          >
                            {t.subcategory ? (
                              <span className="text-[10px] font-medium text-slate-400 truncate">{t.subcategory.name}</span>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">None</span>
                            )}
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'subcategory'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('item') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {isItemEditing ? (
                          <CustomSelect
                            value={editValue}
                            onChange={val => {
                              setEditValue(val);
                              saveEditingCell(t, 'item', val);
                            }}
                            options={activeItems.map(i => ({ value: i.id, label: i.name }))}
                            placeholder="Select Item…"
                            onBlur={() => saveEditingCell(t, 'item', editValue)}
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                          >
                            {(t as any).item ? (
                              <span className="text-[10px] font-medium text-slate-400 truncate">{(t as any).item.name}</span>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">None</span>
                            )}
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'item'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('payment_mode') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {isPaymentModeEditing ? (
                          <CustomSelect
                            value={editValue}
                            onChange={val => {
                              setEditValue(val);
                              saveEditingCell(t, 'payment_mode', val);
                            }}
                            options={PAYMENT_MODES.map(pm => ({ value: pm.value, label: pm.label }))}
                            placeholder="Select Payment…"
                            onBlur={() => saveEditingCell(t, 'payment_mode', editValue)}
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                          >
                            {(t as any).payment_mode ? (
                              <span className="text-[10px] font-bold text-slate-400 uppercase truncate">{(t as any).payment_mode.replace('_', ' ')}</span>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">None</span>
                            )}
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'payment_mode'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('is_in') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {typeof (t as any).is_in !== 'undefined' && (
                          isInEditing ? (
                            <CustomSelect
                              value={editValue === true ? 'true' : 'false'}
                              onChange={val => {
                                const boolVal = val === 'true';
                                setEditValue(boolVal);
                                saveEditingCell(t, 'is_in', boolVal);
                              }}
                              options={SAVING_DIRECTIONS}
                              onBlur={() => saveEditingCell(t, 'is_in', editValue)}
                              autoFocus
                            />
                          ) : (
                            <div
                              className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                            >
                              <span className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${(t as any).is_in ? 'text-emerald-500 bg-emerald-500/10' : 'text-rose-500 bg-rose-500/10'}`}>
                                {(t as any).is_in ? 'In' : 'Out'}
                              </span>
                              <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'is_in'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                            </div>
                          )
                        )}
                      </td>
                    )}
                    {visibleColumns.has('is_give') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {typeof (t as any).is_give !== 'undefined' && (
                          isGiveEditing ? (
                            <CustomSelect
                              value={editValue === true ? 'true' : 'false'}
                              onChange={val => {
                                const boolVal = val === 'true';
                                setEditValue(boolVal);
                                saveEditingCell(t, 'is_give', boolVal);
                              }}
                              options={REVOLVING_DIRECTIONS}
                              onBlur={() => saveEditingCell(t, 'is_give', editValue)}
                              autoFocus
                            />
                          ) : (
                            <div
                              className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                            >
                              <span className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${(t as any).is_give ? 'text-blue-500 bg-blue-500/10' : 'text-violet-500 bg-violet-500/10'}`}>
                                {(t as any).is_give ? 'Given' : 'Received'}
                              </span>
                              <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'is_give'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                            </div>
                          )
                        )}
                      </td>
                    )}
                    {visibleColumns.has('closed') && (
                      <td className={`${cellPadding} whitespace-nowrap`}>
                        {typeof (t as any).closed !== 'undefined' && (
                          isClosedEditing ? (
                            <CustomSelect
                              value={editValue === true ? 'true' : 'false'}
                              onChange={val => {
                                const boolVal = val === 'true';
                                setEditValue(boolVal);
                                saveEditingCell(t, 'closed', boolVal);
                              }}
                              options={REVOLVING_STATUSES}
                              onBlur={() => saveEditingCell(t, 'closed', editValue)}
                              autoFocus
                            />
                          ) : (
                            <div
                              className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                            >
                              <span className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${(t as any).closed ? 'text-slate-500 bg-slate-500/10' : 'text-amber-500 bg-amber-500/10'}`}>
                                {(t as any).closed ? 'Closed' : 'Active'}
                              </span>
                              <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'closed'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                            </div>
                          )
                        )}
                      </td>
                    )}
                    {visibleColumns.has('notes') && (
                      <td className={`${cellPadding} min-w-[150px]`}>
                        {isNotesEditing ? (
                          <input
                            type="text"
                            value={editValue || ''}
                            onChange={e => setEditValue(e.target.value)}
                            onBlur={() => saveEditingCell(t, 'notes', editValue)}
                            onKeyDown={e => handleKeyDown(e, t, 'notes')}
                            className="px-2 py-0.5 border border-cyan-500/50 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-cyan-500 w-full"
                            placeholder="Notes…"
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-between min-w-0 w-full gap-2"
                          >
                            <span className="text-[10px] text-slate-400 line-clamp-1 flex-1" title={t.notes || ''}>{t.notes || <span className="italic opacity-50">None</span>}</span>
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'notes'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    {visibleColumns.has('group') && (
                      <td className={`${cellPadding} min-w-[120px]`}>
                        <div className="flex items-center gap-1.5">
                          {t.group ? (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/groups/${t.group.id}`);
                              }}
                              className="px-2 py-0.5 text-[10px] font-bold rounded-lg text-white hover:opacity-80 transition-opacity cursor-pointer flex items-center gap-1"
                              style={{ backgroundColor: t.group.color || '#06b6d4' }}
                            >
                              <FolderClosed className="w-2.5 h-2.5" />
                              {t.group.name}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500 italic text-[10px]">None</span>
                          )}
                        </div>
                      </td>
                    )}
                    {visibleColumns.has('amount') && (
                      <td className={`${cellPadding} text-right font-bold tabular-nums whitespace-nowrap ${viewMode === 'compact' ? 'text-xs' : 'text-sm'} ${getAmountColor(t)}`}>
                        {isAmountEditing ? (
                          <input
                            type="number"
                            value={editValue === null ? '' : editValue}
                            onChange={e => setEditValue(e.target.value === '' ? null : parseFloat(e.target.value))}
                            onBlur={() => saveEditingCell(t, 'value', editValue)}
                            onKeyDown={e => handleKeyDown(e, t, 'value')}
                            className="px-2 py-0.5 border border-cyan-500/50 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-cyan-500 max-w-[100px] text-right"
                            autoFocus
                          />
                        ) : (
                          <div
                            className="group/cell flex items-center justify-end min-w-0 w-full"
                          >
                            <span>{getAmountSign(t)}₹{t.value.toLocaleString('en-IN')}</span>
                            <Pencil onClick={(e) => { e.stopPropagation(); startEditingCell(t, 'value'); }} className="w-3 h-3 text-slate-400 opacity-0 group-hover/cell:opacity-100 hover:text-cyan-500 transition-opacity ml-1.5 shrink-0 cursor-pointer" />
                          </div>
                        )}
                      </td>
                    )}
                    <td className={`${cellPadding} text-right`}>
                      <div className={`flex items-center justify-end ${viewMode === 'compact' ? 'gap-0.5' : 'gap-1'} opacity-0 group-hover:opacity-100 transition-all`}>
                        <button onClick={() => onEdit(t)} className={`text-slate-400 hover:text-cyan-500 hover:bg-cyan-500/10 rounded-lg transition-all ${viewMode === 'compact' ? 'p-1' : 'p-2'}`}><Pencil className="w-4 h-4" /></button>
                        <button onClick={() => { setDeletingId(t.id); setIsDeleteDialogOpen(true); }} className={`text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-all ${viewMode === 'compact' ? 'p-1' : 'p-2'}`}><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile View: Card List */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/20">
          {transactions.length === 0 ? (
            <div className="p-10 text-center text-slate-500 font-medium">No transactions found.</div>
          ) : (
            transactions.map(t => (
              <div
                key={t.id}
                onClick={(e) => handleRowClick(e, t)}
                className={`group p-4 active:bg-slate-50 dark:active:bg-slate-800/50 transition-colors cursor-pointer ${selectedIds.has(t.id) ? 'bg-cyan-500/5' : ''}`}
              >
                <div className="flex items-start">
                  {currentTab !== 'all' && (
                    <div className={`transition-all duration-300 overflow-hidden ${isSelectionMode || selectedIds.size > 0 ? 'w-10 opacity-100' : 'w-0 opacity-0'}`}>
                      <div className="pt-1 pr-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(t.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            const next = new Set(selectedIds);
                            if (next.has(t.id)) next.delete(t.id); else next.add(t.id);
                            setSelectedIds(next);
                          }}
                          className="w-5 h-5 rounded-lg accent-cyan-500 border-2 border-slate-300 dark:border-slate-600 focus:ring-0 cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex items-center gap-2 truncate">
                        <CategoryIcon category={t.category} size="sm" />
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">{t.description}</span>
                      </div>
                      <div className={`text-sm font-black tabular-nums whitespace-nowrap ${getAmountColor(t)}`}>
                        {getAmountSign(t)}₹{t.value.toLocaleString('en-IN')}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                      <div className="flex items-center gap-2 text-slate-400">
                        <span>{new Date(t.transaction_time).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</span>
                        <span>•</span>
                        <span className="text-slate-500">{t.category?.name || 'Uncategorized'}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md ${t.type === 'EXPENSE' ? 'bg-rose-500/10 text-rose-500' :
                        t.type === 'INCOME' ? 'bg-emerald-500/10 text-emerald-500' :
                          t.type === 'SAVING' ? 'bg-violet-500/10 text-violet-500' :
                            'bg-blue-500/10 text-blue-500'
                        }`}>
                        {t.type}
                      </span>
                    </div>

                        {((t as any).payment_mode || t.notes || t.funding_goal || t.funding_loan || t.group) && (
                      <div className="pt-0.5 flex gap-2 flex-wrap animate-in fade-in duration-200">
                        {t.funding_goal && (
                          <span className="px-1.5 py-0.5 bg-violet-500/10 text-violet-500 dark:bg-violet-500/20 dark:text-violet-400 text-[9px] font-black rounded border border-violet-500/20 flex items-center gap-1">
                            <span>{t.funding_goal.icon || '🎯'}</span>
                            <span>{t.funding_goal.name}</span>
                          </span>
                        )}
                        {t.funding_loan && (
                          <span className="px-1.5 py-0.5 bg-cyan-500/10 text-cyan-600 dark:bg-cyan-500/20 dark:text-cyan-400 text-[9px] font-black rounded border border-cyan-500/20 flex items-center gap-1">
                            <span>🏛️</span>
                            <span>{t.funding_loan.name}</span>
                          </span>
                        )}
                        {t.group && (
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/groups/${t.group.id}`);
                            }}
                            className="px-1.5 py-0.5 text-[9px] font-black rounded text-white flex items-center gap-1 hover:opacity-80 transition-opacity cursor-pointer"
                            style={{ backgroundColor: t.group.color || '#06b6d4' }}
                          >
                            <FolderClosed className="w-2.5 h-2.5" />
                            <span>{t.group.name}</span>
                          </span>
                        )}
                        {(t as any).payment_mode && (
                          <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-[9px] text-slate-500 rounded border border-slate-200 dark:border-slate-700">
                            {(t as any).payment_mode.replace('_', ' ')}
                          </span>
                        )}
                        {t.notes && (
                          <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-[9px] text-slate-400 rounded max-w-[120px] truncate">
                            {t.notes}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
        {currentTab !== 'all' && transactions.length > 0 && (
          <div className="p-4 px-6 border-t border-slate-100 dark:border-slate-800/50 bg-slate-50/50 dark:bg-slate-900/50 flex justify-between lg:justify-end items-center gap-4">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Page Total</span>
            <span className={`text-lg font-black tabular-nums ${pageTotal >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
              {pageTotal >= 0 ? '+' : '-'}₹{Math.abs(pageTotal).toLocaleString('en-IN')}
            </span>
          </div>
        )}
      </div>

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        hasMore={hasMore}
        onPageChange={setCurrentPage}
        pageSize={pageSize}
        onPageSizeChange={handlePageSizeChange}
      />
      </>
      )}

      <ConfirmationDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={confirmDelete}
        title="Delete Transaction"
        message="Are you sure you want to delete this record? This cannot be undone."
      />

      {/* Bulk Edit Dialog */}
      {isBulkEditDialogOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="my-auto flex flex-col w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 scale-in-center max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-4rem)]">
            <div className="mb-6 shrink-0">
              <h3 className="text-xl font-black text-slate-900 dark:text-white mb-1">Bulk Edit</h3>
              <p className="text-sm font-medium text-slate-500">Updating {selectedIds.size} transaction(s)</p>
            </div>

            <div className="space-y-4 mb-6 overflow-y-auto flex-1 pr-1">
              <select
                className={`${selectClass} w-full`}
                value={bulkField}
                onChange={e => {
                  setBulkField(e.target.value as BulkField | '');
                  setBulkFundingGoalId('');
                  setBulkFundingLoanId('');
                  setBulkGroupId('');
                }}
              >
                <option value="">Choose Field…</option>
                <option value="category">Category</option>
                <option value="subcategory">Sub-Category</option>
                <option value="item">Item</option>
                <option value="notes">Notes</option>
                <option value="payment_mode">Payment Mode</option>
                <option value="credit_card">Credit Card</option>
                <option value="group">Transaction Group</option>
                {currentTab !== 'income' && currentTab !== 'all' && (
                  <>
                    <option value="funding_goal">Fund from Goal</option>
                    <option value="funding_loan">Fund from Loan</option>
                  </>
                )}
                {currentTab === 'saving' && <option value="is_in">In/Out</option>}
                {currentTab === 'revolving' && (
                  <>
                    <option value="is_give">Give/Receive</option>
                    <option value="closed">Status</option>
                  </>
                )}
              </select>

              {bulkField === 'category' && (
                <select className={`${selectClass} w-full`} value={bulkCategoryId} onChange={e => setBulkCategoryId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Select Category…</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}

              {bulkField === 'subcategory' && (
                <>
                  <select className={`${selectClass} w-full`} value={bulkCategoryId} onChange={e => setBulkCategoryId(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Category…</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select className={`${selectClass} w-full`} value={bulkSubCategoryId} onChange={e => setBulkSubCategoryId(e.target.value ? Number(e.target.value) : '')} disabled={!bulkCategoryId}>
                    <option value="">Sub-Category…</option>
                    {subCategories.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </>
              )}

              {bulkField === 'item' && (
                <>
                  <select className={`${selectClass} w-full`} value={bulkCategoryId} onChange={e => setBulkCategoryId(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Category…</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select className={`${selectClass} w-full`} value={bulkSubCategoryId} onChange={e => setBulkSubCategoryId(e.target.value ? Number(e.target.value) : '')} disabled={!bulkCategoryId}>
                    <option value="">Sub-Category…</option>
                    {subCategories.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <select className={`${selectClass} w-full`} value={bulkItemId} onChange={e => setBulkItemId(e.target.value ? Number(e.target.value) : '')} disabled={!bulkSubCategoryId}>
                    <option value="">Item…</option>
                    {items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </>
              )}

              {bulkField === 'payment_mode' && (
                <select className={`${selectClass} w-full`} value={bulkPaymentMode} onChange={e => setBulkPaymentMode(e.target.value)}>
                  <option value="">Select Payment Mode…</option>
                  {PAYMENT_MODES.map(pm => <option key={pm.value} value={pm.value}>{pm.label}</option>)}
                </select>
              )}

              {bulkField === 'is_in' && (
                <select className={`${selectClass} w-full`} value={bulkIsIn ? 'true' : 'false'} onChange={e => setBulkIsIn(e.target.value === 'true')}>
                  <option value="">Select Direction…</option>
                  {SAVING_DIRECTIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              )}

              {bulkField === 'is_give' && (
                <select className={`${selectClass} w-full`} value={bulkIsGive ? 'true' : 'false'} onChange={e => setBulkIsGive(e.target.value === 'true')}>
                  <option value="">Select Direction…</option>
                  {REVOLVING_DIRECTIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              )}

              {bulkField === 'closed' && (
                <select className={`${selectClass} w-full`} value={bulkClosed ? 'true' : 'false'} onChange={e => setBulkClosed(e.target.value === 'true')}>
                  <option value="">Select Status…</option>
                  {REVOLVING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              )}

              {bulkField === 'credit_card' && (
                <select
                  className={`${selectClass} w-full`}
                  value={bulkCreditCardId}
                  onChange={e => setBulkCreditCardId(e.target.value ? Number(e.target.value) : '')}
                  onFocus={() => {
                    if (creditCards.length === 0) {
                      api.getCreditCards().then(res => setCreditCards(res.data));
                    }
                  }}
                >
                  <option value="">Select Credit Card…</option>
                  {creditCards.map(cc => <option key={cc.id} value={cc.id}>{cc.nickname} ({cc.issuer})</option>)}
                </select>
              )}

              {bulkField === 'group' && (
                <select
                  className={`${selectClass} w-full`}
                  value={bulkGroupId}
                  onChange={e => setBulkGroupId(e.target.value ? Number(e.target.value) : '')}
                >
                  <option value="">No Group (Clear Assignment)</option>
                  {getFilteredBulkGroups().map(g => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}

              {bulkField === 'funding_goal' && (
                <select
                  value={bulkFundingGoalId}
                  onChange={(e) => setBulkFundingGoalId(e.target.value ? Number(e.target.value) : '')}
                  className={`${selectClass} w-full`}
                >
                  <option value="">Do not fund from a Goal (Clear funding)</option>
                  {goals
                    .filter(g => !g.is_closed && getAvailableBalance(g) > 0)
                    .map(g => {
                      const available = getAvailableBalance(g);
                      return (
                        <option key={g.id} value={g.id}>
                          {g.icon || '🎯'} {g.name} — Available: ₹{available.toLocaleString('en-IN')} ({g.goal_type === 'ONE_TIME' ? 'One-Time' : 'Persistent'})
                        </option>
                      );
                    })}
                </select>
              )}

              {bulkField === 'funding_loan' && (
                <select
                  value={bulkFundingLoanId}
                  onChange={(e) => setBulkFundingLoanId(e.target.value ? Number(e.target.value) : '')}
                  className={`${selectClass} w-full`}
                >
                  <option value="">Do not fund from a Loan (Clear funding)</option>
                  {loans
                    .filter(l => !l.is_closed && getAvailableLoanBalance(l) > 0)
                    .map(l => {
                      const available = getAvailableLoanBalance(l);
                      return (
                        <option key={l.id} value={l.id}>
                          🏛️ {l.name} — Available: ₹{available.toLocaleString('en-IN')}
                        </option>
                      );
                    })}
                </select>
              )}

              {bulkField === 'notes' && (
                <input
                  type="text"
                  className={`${selectClass} w-full`}
                  placeholder="Enter Notes…"
                  value={bulkNotes}
                  onChange={e => setBulkNotes(e.target.value)}
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800/60 bg-white dark:bg-slate-900 shrink-0 mt-auto">
              <button
                onClick={() => setIsBulkEditDialogOpen(false)}
                className="px-5 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors uppercase tracking-widest"
              >
                Cancel
              </button>
              <button
                onClick={handleBulkUpdate}
                disabled={bulkLoading || !bulkField}
                className="px-6 py-2.5 rounded-xl text-sm font-bold bg-cyan-600 text-white shadow-lg shadow-cyan-600/20 hover:bg-cyan-500 transition-colors disabled:opacity-50 uppercase tracking-widest"
              >
                Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmationDialog
        isOpen={isBulkDeleteDialogOpen}
        onClose={() => setIsBulkDeleteDialogOpen(false)}
        onConfirm={confirmBulkDelete}
        title="Delete Transactions"
        message={`Are you sure you want to delete the ${selectedIds.size} selected transaction(s)? This action cannot be undone.`}
      />

      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        currentTab={currentTab}
        activeFilters={filters}
        currentPage={currentPage}
        pageSize={pageSize}
        sortDirection={sortDirection}
        sortBy={sortBy}
      />
    </div>
  );
};

export default Transactions;
