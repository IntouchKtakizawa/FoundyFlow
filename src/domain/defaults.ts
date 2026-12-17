/**
 * Built-in categories, merchant rules and account presets. Built-in records use
 * fixed ids so seeding is idempotent: seeding twice (or on two devices) writes
 * the same documents instead of creating duplicates.
 */
import type { Category, MerchantRule, Settings } from '../types/schemas';

interface CategorySeed {
  id: string;
  name: string;
  kind: 'expense' | 'income';
  icon: string;
  color: string;
}

export const CHORE_CATEGORY_ID = 'cat-chore';

export const DEFAULT_CATEGORIES: CategorySeed[] = [
  { id: 'cat-food', name: 'Food and drinks', kind: 'expense', icon: 'utensils', color: '#c4502f' },
  { id: 'cat-transport', name: 'Transport', kind: 'expense', icon: 'train-front', color: '#3339a9' },
  { id: 'cat-shopping', name: 'Shopping', kind: 'expense', icon: 'shopping-bag', color: '#b8456a' },
  { id: 'cat-entertainment', name: 'Entertainment', kind: 'expense', icon: 'clapperboard', color: '#7a68c9' },
  { id: 'cat-education', name: 'Education', kind: 'expense', icon: 'graduation-cap', color: '#5f7a1f' },
  { id: 'cat-technology', name: 'Technology', kind: 'expense', icon: 'cpu', color: '#292e93' },
  { id: 'cat-subscriptions', name: 'Subscriptions', kind: 'expense', icon: 'repeat', color: '#8a5a00' },
  { id: 'cat-health', name: 'Health', kind: 'expense', icon: 'heart-pulse', color: '#a8261c' },
  { id: 'cat-gifts-out', name: 'Gifts', kind: 'expense', icon: 'gift', color: '#c4502f' },
  { id: 'cat-personal', name: 'Personal', kind: 'expense', icon: 'user', color: '#5c585b' },
  { id: 'cat-other-out', name: 'Other', kind: 'expense', icon: 'circle-dashed', color: '#5c585b' },
  { id: 'cat-allowance', name: 'Allowance', kind: 'income', icon: 'wallet', color: '#246b43' },
  { id: CHORE_CATEGORY_ID, name: 'Chore', kind: 'income', icon: 'home', color: '#246b43' },
  { id: 'cat-gifts-in', name: 'Gifts', kind: 'income', icon: 'gift', color: '#246b43' },
  { id: 'cat-freelance', name: 'Freelance', kind: 'income', icon: 'briefcase', color: '#246b43' },
  { id: 'cat-business', name: 'Business income', kind: 'income', icon: 'building-2', color: '#246b43' },
  { id: 'cat-reimbursements', name: 'Reimbursements', kind: 'income', icon: 'receipt', color: '#246b43' },
  { id: 'cat-other-in', name: 'Other', kind: 'income', icon: 'circle-dashed', color: '#246b43' },
];

export const DEFAULT_RULES: { id: string; pattern: string; match: MerchantRule['match']; categoryId: string }[] = [
  { id: 'rule-sukiya', pattern: 'Sukiya', match: 'contains', categoryId: 'cat-food' },
  { id: 'rule-7eleven', pattern: '7-Eleven', match: 'contains', categoryId: 'cat-food' },
  { id: 'rule-starbucks', pattern: 'Starbucks', match: 'contains', categoryId: 'cat-food' },
  { id: 'rule-grabfood', pattern: 'GrabFood', match: 'contains', categoryId: 'cat-food' },
  { id: 'rule-bts', pattern: 'BTS', match: 'contains', categoryId: 'cat-transport' },
  { id: 'rule-mrt', pattern: 'MRT', match: 'contains', categoryId: 'cat-transport' },
  { id: 'rule-grab', pattern: 'Grab', match: 'exact', categoryId: 'cat-transport' },
  { id: 'rule-bolt', pattern: 'Bolt', match: 'contains', categoryId: 'cat-transport' },
  { id: 'rule-github', pattern: 'GitHub', match: 'contains', categoryId: 'cat-technology' },
  { id: 'rule-apple', pattern: 'Apple', match: 'startsWith', categoryId: 'cat-technology' },
  { id: 'rule-spotify', pattern: 'Spotify', match: 'contains', categoryId: 'cat-subscriptions' },
  { id: 'rule-netflix', pattern: 'Netflix', match: 'contains', categoryId: 'cat-subscriptions' },
  { id: 'rule-youtube', pattern: 'YouTube Premium', match: 'contains', categoryId: 'cat-subscriptions' },
  { id: 'rule-shopee', pattern: 'Shopee', match: 'contains', categoryId: 'cat-shopping' },
  { id: 'rule-lazada', pattern: 'Lazada', match: 'contains', categoryId: 'cat-shopping' },
  { id: 'rule-boots', pattern: 'Boots', match: 'contains', categoryId: 'cat-health' },
];

export function defaultCategoryRecords(now: string): Category[] {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c, archived: false, builtin: true, createdAt: now, updatedAt: now, rev: 1 }));
}

export function defaultRuleRecords(now: string): MerchantRule[] {
  return DEFAULT_RULES.map((r) => ({ ...r, priority: 100, active: true, builtin: true, createdAt: now, updatedAt: now, rev: 1 }));
}

export function defaultSettings(now: string): Settings {
  return {
    id: 'prefs',
    updatedAt: now,
    rev: 1,
    currency: 'THB',
    locale: 'en-US',
    timeZone: 'Asia/Bangkok',
    dateFormat: 'd MMM yyyy',
    theme: 'system',
    onboardingComplete: false,
  };
}

/** Optional Thai bank presets. FoundyLedger never asks for account numbers or credentials. */
export const THAI_BANK_PRESETS = [
  { key: 'scb', name: 'SCB', fullName: 'Siam Commercial Bank', color: '#4e2a84' },
  { key: 'kbank', name: 'KBank', fullName: 'Kasikornbank', color: '#138f2d' },
  { key: 'ktb', name: 'Krungthai', fullName: 'Krungthai Bank', color: '#1ba5e0' },
  { key: 'bbl', name: 'Bangkok Bank', fullName: 'Bangkok Bank', color: '#1e4598' },
] as const;

export const ACCOUNT_TYPE_LABELS = {
  bank: 'Bank account',
  cash: 'Physical cash',
  savings: 'Savings',
  wallet: 'Digital wallet',
  other: 'Other',
} as const;

export const ACCOUNT_TYPE_ICONS = {
  bank: 'landmark',
  cash: 'banknote',
  savings: 'piggy-bank',
  wallet: 'smartphone',
  other: 'wallet',
} as const;

export const COMMON_CURRENCIES = ['THB', 'USD', 'EUR', 'GBP', 'JPY', 'SGD', 'AUD', 'CNY', 'KRW', 'MYR', 'VND', 'LAK'] as const;

export const LOCALES = [
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'th-TH', label: 'Thai number format' },
  { value: 'ja-JP', label: 'Japanese number format' },
] as const;
