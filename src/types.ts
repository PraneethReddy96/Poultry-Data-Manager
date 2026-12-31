export type UserRole = 'worker' | 'supervisor' | 'owner';

export interface Farm {
  id: number;
  name: string;
  code: string;
  location: string;
  notes: string;
  active: boolean;
  shed_count?: number;
  live_birds?: number;
  supervisor_count?: number;
  missing_today?: number;
  today_eggs_trays?: number;
  today_good_eggs?: number;
  today_damage_eggs?: number;
  today_feed_kg?: number;
  created_at?: string;
}

export interface FarmComparisonRow {
  farm_id: number;
  code: string;
  name: string;
  location: string;
  shed_count: number;
  live_birds: number;
  missing_today: number;
  eggs_trays: number;
  damage_eggs: number;
  feed_kg: number;
  lay_rate_pct: number;
  egg_revenue: number;
  feed_cost: number;
  net_profit: number;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  phone: string;
  active: boolean;
  farm_id?: number | null;
  farm_name?: string | null;
  farm_code?: string | null;
  supervisor_id?: number | null;
  supervisor_name?: string | null;
  must_change_password?: boolean;
  assignedShedIds: number[];
  created_at?: string;
}

export interface ShedWorker {
  id: number;
  name: string;
  email: string;
}

export interface Shed {
  id: number;
  farm_id?: number | null;
  farm_name?: string | null;
  farm_code?: string | null;
  code: string;
  name: string;
  capacity: number;
  initial_birds: number;
  live_birds: number;
  total_mortality: number;
  bird_type: string;
  breed: string;
  placement_date: string;
  age_days: number;
  age_weeks: number;
  age_set?: boolean;
  culled_date?: string | null;
  is_culled?: boolean;
  status: 'active' | 'rest' | 'archived';
  notes: string;
  today_log: {
    id: number;
    status: LogStatus;
    eggs_good: number;
    eggs_broken: number;
    feed_kg: number;
    mortality: number;
    culling?: number;
    eggs_sold?: number;
    sales_value?: number;
    vaccine_done: number;
    submitted_by: number | null;
  } | null;
  overdue_vaccines: number;
  due_today_vaccines: number;
  workers: ShedWorker[];
}

export type LogStatus = 'pending' | 'approved' | 'flagged';

export interface DailyLog {
  id: number;
  farm_id?: number | null;
  farm_name?: string | null;
  farm_code?: string | null;
  shed_id: number;
  shed_code: string;
  shed_name: string;
  log_date: string;
  submitted_by: number | null;
  submitted_by_name: string | null;
  opening_birds: number | null;
  feed_kg: number;
  feed_type: string;
  feed_stage?: 'grower' | 'layer';
  eggs_good: number;
  eggs_broken: number;
  mortality: number;
  culling: number;
  eggs_sold: number;
  sale_rate: number;
  sales_value: number;
  buyer_name: string;
  supervisor_remarks: string;
  feeds?: DailyLogFeedEntry[];
  photos?: PhotoMeta[];
  vaccine_done: number;
  vaccine_schedule_id: number | null;
  vaccine_name: string;
  vaccine_method: string;
  vaccine_batch: string;
  notes: string;
  status: LogStatus;
  reviewed_by: number | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
  updated_at: string;
}

export type VaccineComputedStatus = 'overdue' | 'due_today' | 'upcoming' | 'completed' | 'skipped';

export interface VaccineSchedule {
  id: number;
  shed_id: number;
  shed_code: string;
  shed_name: string;
  placement_date: string;
  vaccine_name: string;
  target_age_days: number | null;
  age_at_due_days?: number;
  due_date: string;
  method: string;
  dose: string;
  notes: string;
  status: 'scheduled' | 'completed' | 'skipped';
  computed_status: VaccineComputedStatus;
  completed_date: string | null;
  completed_by: number | null;
  completed_by_name: string | null;
  daily_log_id: number | null;
}

export interface TodayBoardItem {
  shed_id: number;
  code: string;
  name: string;
  bird_type: string;
  workers: { id: number; name: string }[];
  log: DailyLog | null;
  state: LogStatus | 'missing';
  due_vaccines: {
    id: number;
    vaccine_name: string;
    due_date: string;
    method: string;
    status: string;
    computed_status: VaccineComputedStatus;
  }[];
}

export interface AnalyticsResponse {
  range: { from: string; to: string; shedId: number | 'all' };
  kpis: {
    activeSheds: number;
    liveBirds: number;
    totalEggs: number;
    goodEggs: number;
    brokenEggs: number;
    totalEggTrays?: number;
    totalEggRevenue?: number;
    totalFeedCost?: number;
    totalProfit?: number;
    avgProfitPerDay?: number;
    latestEggRatePerTray?: number;
    latestFeedRatePerKg?: number;
    brokenPct: number;
    totalFeedKg: number;
    totalMortality: number;
    totalCulling?: number;
    mortalityPct: number;
    avgLayRatePct: number;
    feedPer100EggsKg: number;
    feedPerBirdGrams: number;
    totalEggsSold?: number;
    totalSalesValue?: number;
    todaySalesValue?: number;
    currentEggStock?: number;
    currentFeedStockKg?: number;
    totalMedicineCost?: number;
    pendingLogs: number;
    flaggedLogs: number;
    missingToday: number;
    vaccinesCompleted: number;
    vaccinesUpcoming: number;
    vaccinesOverdue: number;
    vaccinesDueToday: number;
  };
  dailyTrend: {
    date: string;
    eggs_good: number;
    eggs_broken: number;
    eggs_total: number;
    eggs_trays?: number;
    egg_rate_per_tray?: number;
    feed_rate_per_kg?: number;
    egg_revenue?: number;
    feed_cost?: number;
    daily_profit?: number;
    feed_kg: number;
    mortality: number;
    bird_count: number;
    lay_rate_pct: number;
  }[];
  shedComparison: {
    shed_id: number;
    code: string;
    name: string;
    bird_type: string;
    live_birds: number;
    initial_birds: number;
    days_logged: number;
    eggs_good: number;
    eggs_broken: number;
    eggs_total: number;
    eggs_trays?: number;
    egg_rate_per_tray?: number;
    feed_rate_per_kg?: number;
    egg_revenue?: number;
    feed_cost?: number;
    daily_profit?: number;
    feed_kg: number;
    mortality: number;
    vaccines_done: number;
    lay_rate_pct: number;
    broken_pct: number;
    mortality_pct: number;
    feed_per_100_eggs_kg: number;
    feed_per_bird_g: number;
  }[];
  feedByType: { feed_type: string; category?: string; kg: number }[];
  farmComparison?: FarmComparisonRow[];
}

export interface EggStockResponse {
  summary: {
    total_good_eggs: number;
    total_broken_eggs: number;
    total_sold_eggs: number;
    current_stock_eggs: number;
    current_stock_trays: number;
  };
  movements: {
    date: string;
    good_eggs: number;
    broken_eggs: number;
    sold_eggs: number;
    net_change: number;
  }[];
}

export type PhotoEntityType = 'daily_log' | 'feed_stock';
export type PhotoKind = 'egg_trays' | 'mortality' | 'feed_vehicle' | 'feed_slip' | 'feed_usage' | 'general';

export interface PhotoMeta {
  id: number;
  entity_type: PhotoEntityType;
  entity_id: number;
  photo_kind: PhotoKind;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  caption: string;
  uploaded_by: number | null;
  uploaded_by_name: string | null;
  created_at: string;
  url: string;
}

export interface PendingPhoto {
  id: string;
  photo_kind: PhotoKind;
  data_url: string;
  original_name: string;
  size_bytes: number;
  caption: string;
}

export interface FeedItem {
  id: number;
  category_id: number;
  name: string;
  active: boolean;
}

export interface FeedCategory {
  id: number;
  name: string;
  sort_order: number;
  active: boolean;
  items: FeedItem[];
}

export interface DailyLogFeedEntry {
  feed_item_id: number;
  item_name: string;
  category_name: string;
  quantity_kg: number;
}

export interface FeedStockTxn {
  id: number;
  farm_id?: number | null;
  farm_name?: string | null;
  farm_code?: string | null;
  txn_date: string;
  shed_id: number | null;
  shed_code: string | null;
  txn_type: 'in' | 'adjustment';
  feed_type: string;
  feed_item_id?: number | null;
  item_name?: string;
  category_name?: string;
  quantity_kg: number;
  cost_per_kg: number;
  supplier: string;
  notes: string;
  created_by_name: string | null;
  photos?: PhotoMeta[];
}

export interface FeedBatchItem {
  feed_item_id: number;
  item_name: string;
  category_name: string;
  quantity_kg: number;
  rate_per_kg: number;
}

export interface FeedBatch {
  id: number;
  farm_id?: number | null;
  farm_name?: string | null;
  farm_code?: string | null;
  batch_date: string;
  batch_name: string;
  total_kg: number;
  total_cost: number;
  cost_per_kg: number;
  notes: string;
  created_by_name?: string | null;
  items: FeedBatchItem[];
}

export interface FeedBatchSummary {
  total_mixed_kg: number;
  total_fed_kg: number;
  ready_balance_kg: number;
  latest_cost_per_kg: number;
}

export interface FeedBatchesResponse {
  batches: FeedBatch[];
  summary: FeedBatchSummary;
}

export interface FeedStockResponse {
  summary: {
    total_purchased_kg: number;
    total_used_kg: number;
    balance_kg: number;
    total_cost: number;
  };
  mixedSummary?: FeedBatchSummary;
  byType: {
    feed_item_id?: number;
    feed_type: string;
    category_id?: number;
    category_name?: string;
    purchased_kg: number;
    used_kg: number;
    balance_kg: number;
  }[];
  transactions: FeedStockTxn[];
}

export interface EggSaleRecord {
  id: number;
  source: 'sale' | 'daily_log';
  date: string;
  shed_id: number | null;
  shed_code: string | null;
  quantity_eggs: number;
  rate_per_egg: number;
  total_amount: number;
  buyer_name: string;
  payment_status: 'paid' | 'pending';
  notes: string;
  recorded_by_name: string | null;
  edited_at?: string | null;
  edited_by?: number | null;
  edited_by_name?: string | null;
  edit_count?: number;
}

export interface DailyRateRow {
  date: string;
  shed_count: number;
  eggs_good: number;
  eggs_broken: number;
  eggs_trays: number;
  total_trays: number;
  feed_kg: number;
  mortality: number;
  culling: number;
  feeds: { feed_item_id: number; item_name: string; quantity_kg: number }[];
  egg_photos?: PhotoMeta[];
  saved_egg_rate: number | null;
  saved_feed_rate: number | null;
  notes: string;
  effective_egg_rate: number;
  effective_feed_rate: number;
  cost_source: 'daily_override' | 'ingredients' | 'batch' | 'fallback';
  egg_revenue: number;
  feed_cost: number;
  daily_profit: number;
}

export interface FeedIngredientRate {
  feed_item_id: number;
  item_name: string;
  category_name: string;
  rate_per_kg: number;
  rate_date: string | null;
}

export interface DailyRatesResponse {
  range: { from: string; to: string; shedId: number | 'all' };
  dailyRows: DailyRateRow[];
  latestEggRate: number;
  latestFeedRate: number;
  ingredientRates: FeedIngredientRate[];
}

export interface SalesResponse {
  summary: {
    total_eggs_sold: number;
    total_revenue: number;
    avg_rate: number;
    pending_amount: number;
  };
  sales: EggSaleRecord[];
}

export interface MedicineLog {
  id: number;
  shed_id: number;
  shed_code: string;
  shed_name: string;
  log_date: string;
  medicine_name: string;
  category: 'medicine' | 'vitamin' | 'supplement' | 'dewormer' | 'disinfectant';
  dose: string;
  method: string;
  duration_days: number;
  cost: number;
  reason: string;
  notes: string;
  recorded_by_name: string | null;
}

export interface DailyRateRow {
  date: string;
  shed_count: number;
  eggs_good: number;
  eggs_broken: number;
  eggs_trays: number;
  total_trays: number;
  feed_kg: number;
  mortality: number;
  culling: number;
  feeds: { feed_item_id: number; item_name: string; quantity_kg: number }[];
  egg_photos?: PhotoMeta[];
  saved_egg_rate: number | null;
  saved_feed_rate: number | null;
  notes: string;
  effective_egg_rate: number;
  effective_feed_rate: number;
  cost_source: 'daily_override' | 'ingredients' | 'batch' | 'fallback';
  egg_revenue: number;
  feed_cost: number;
  daily_profit: number;
}

export interface FeedIngredientRate {
  feed_item_id: number;
  item_name: string;
  category_name: string;
  rate_per_kg: number;
  rate_date: string | null;
}

export interface DailyRatesResponse {
  range: { from: string; to: string; shedId: number | 'all' };
  dailyRows: DailyRateRow[];
  latestEggRate: number;
  latestFeedRate: number;
  ingredientRates: FeedIngredientRate[];
}
