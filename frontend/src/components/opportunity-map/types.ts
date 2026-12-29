export type MapTheme = "light" | "dark";
export type ViewMode = "globe" | "map" | "routes";
export type TimeframeMode = "30d" | "12m" | "24m";
export type FilterMode = "all" | "genuine_gap" | "high_score" | "low_tariff" | "red_news";
export type IntelligenceTabId =
  | "overview"
  | "demand"
  | "supply_gap"
  | "tariffs_rules"
  | "logistics"
  | "cost_profit"
  | "competitors"
  | "buyers_suppliers"
  | "news"
  | "sources_confidence";

export interface CatalogProduct {
  id: string;
  name: string;
  hs_code: string;
  category: string;
  unit: string;
  base_unit_price_usd: number;
  workspace_product?: boolean;
}

export interface CatalogCountry {
  iso3: string;
  iso2: string;
  num_id: string;
  name: string;
  flag: string;
  region: string;
  lat: number;
  lng: number;
  port: string;
}

export interface CountrySummaryMarker {
  iso3: string;
  iso2: string;
  num_id: string;
  name: string;
  flag: string;
  region: string;
  lat: number;
  lng: number;
  port: string;
  score: number | null;
  confidence: number;
  limited_data: boolean;
  data_vintage: string;
  demand_usd_m: number | null;
  demand_growth_pct: number;
  supply_gap_class: string;
  has_genuine_gap: boolean;
  import_dependency_pct: number;
  mfn_duty_pct: number;
  fta_duty_pct: number;
  effective_duty_pct: number;
  freight_range_usd: [number, number];
  freight_basis: "quote" | "estimate" | "indicative";
  freight_line_style: "solid" | "dashed" | "dotted";
  transit_days: number;
  estimated_margin_pct: number;
  news_pulse: "green" | "amber" | "red";
  news_counts: { green: number; amber: number; red: number };
  sources: string[];
}

export interface TradeArcItem {
  id: string;
  from_iso3: string;
  to_iso3: string;
  from_lat: number;
  from_lng: number;
  to_lat: number;
  to_lng: number;
  volume_usd_m: number | null;
  score: number | null;
  line_style: "solid" | "dashed" | "dotted";
  freight_basis: "quote" | "estimate" | "indicative";
  transit_days: number;
}

export interface OverviewPayload {
  product: CatalogProduct & {
    india_export_advantage?: string;
    demand_drivers?: string[];
    adjacent_products?: string[];
  };
  origin: CatalogCountry;
  timeframe: TimeframeMode;
  month: number;
  kpis: {
    addressable_demand_usd_m: number;
    demand_delta_pct: number;
    genuine_gap_markets: number;
    gap_delta_pct: number;
    avg_opportunity_score: number;
    score_delta_pct: number;
    avg_confidence_pct: number;
    countries_indexed: number;
  };
  top_10: CountrySummaryMarker[];
  countries: CountrySummaryMarker[];
  all_countries: CountrySummaryMarker[];
  trade_arcs: TradeArcItem[];
  trend_series: { period: string; import_demand: number; supply_gap: number; opportunity_score: number }[];
  cached_at: string;
  cache_policy: string;
}

export interface HoverPeekPayload {
  iso3: string;
  name: string;
  flag: string;
  region?: string;
  limited_data: boolean;
  score: number | null;
  confidence: number;
  data_vintage?: string;
  annual_demand_usd_m?: number | null;
  demand_growth_pct?: number;
  supply_gap_class?: string;
  mfn_duty_pct?: number;
  fta_duty_pct?: number;
  freight_range_usd?: [number, number];
  freight_basis?: "quote" | "estimate" | "indicative";
  news_counts?: { green: number; amber: number; red: number };
  sources?: string[];
}

export interface ScoreFactor {
  key: string;
  label: string;
  weight_pct: number;
  raw_score: number;
  weighted_contribution: number;
  source_id: string;
}

export interface LandedCostResult {
  incoterm: "EXW" | "FOB" | "CIF" | "DDP";
  incoterm_handoff: string;
  cif_value_usd: number;
  fob_value_usd?: number;
  import_duty_usd: number;
  sws_amount_usd?: number;
  trade_remedy_usd?: number;
  mpf_usd?: number;
  hmf_usd?: number;
  taxable_customs_base_usd?: number;
  tax_base_formula?: string;
  total_border_charges_usd?: number;
  import_taxes_usd: number;
  total_landed_cost_usd: number;
  total_landed_cost_inr: number;
  selling_price_usd: number;
  gross_profit_usd: number;
  profit_margin_pct: number;
  break_even_price_usd: number;
  fx_rate_inr: number;
  risk_flag: string;
  cost_basis: "estimate";
  disclaimer: string;
}

export interface CountryDetailPayload {
  iso3: string;
  iso2?: string;
  name: string;
  flag: string;
  region?: string;
  lat?: number;
  lng?: number;
  port?: string;
  airport?: string;
  limited_data: boolean;
  product: CatalogProduct;
  origin: CatalogCountry;
  score_bundle: {
    score: number | null;
    confidence: number;
    limited_data: boolean;
    estimated_margin_pct?: number;
    effective_duty_pct?: number;
    why_this_score: {
      score?: number | null;
      confidence: number;
      formula?: string;
      summary?: string;
      factors: ScoreFactor[];
      risks: string[];
      opportunities: string[];
      missing_or_outdated_data: string[];
    };
  };
  overview: {
    bullets: string[];
    provider?: string;
    cited_source_ids?: string[];
    mini_stats: Record<string, any>;
    top_news: any[];
  };
  demand?: {
    annual_value_usd_m: number;
    yoy_growth_pct: number;
    import_dependency_pct: number;
    domestic_production_mt: number;
    consumption_mt: number;
    series_5y: { year: string; value_usd_m: number; volume_kt: number }[];
    seasonality_pattern: string;
    demand_drivers: string[];
    adjacent_products: string[];
    source_id: string;
    vintage: string;
  };
  supply_gap?: {
    classification: string;
    has_genuine_gap: boolean;
    self_sufficiency_pct: number;
    import_dependency_pct: number;
    production_mt: number;
    consumption_mt: number;
    imports_mt: number;
    top_supplier_dependencies: { country: string; share_pct: number; avg_price_index: number }[];
    gap_trend: string;
    explanation: string;
    source_id: string;
    vintage: string;
  };
  tariffs_rules?: {
    hs_code: string;
    mfn_duty_pct: number;
    fta_duty_pct: number;
    effective_duty_pct: number;
    import_vat_pct: number;
    antidumping_pct: number;
    fta_note: string;
    export_restrictions: string;
    quotas_licensing: string;
    sanctions_status: string;
    certifications: string[];
    packaging_rules: string;
    mandatory_docs: string[];
    checklist: {
      id: string;
      label: string;
      category: string;
      checked: boolean;
      effective_date: string;
      verification_status: string;
      source: string;
    }[];
    effective_date: string;
    verification_status: string;
    customs_disclaimer: string;
    source_id: string;
    tariff_coverage_status?: string;
    regulation_coverage_status?: string;
    data_classification?: string;
    vat_name?: string;
    tax_base?: string;
    sws_pct?: number;
    mpf_pct?: number;
    hmf_pct?: number;
    source_authority?: string;
    source_url?: string;
    remedies?: {
      remedy_type: string;
      title: string;
      rate_display: string;
      status: string;
      source_authority: string;
      source_url: string;
    }[];
    agreements?: {
      code: string;
      name: string;
      agreement_type: string;
      status: string;
      official_url: string;
      coo_authority: string;
      eligibility_warning: string;
      applicable_rule_of_origin: {
        criterion_type: string;
        rvc_min_pct: number | null;
        ctc_requirement: string;
        product_specific_rule: string;
        required_coo_form: string;
        indicative_pref_rate_pct: number | null;
      };
    }[];
    ntm_measures?: {
      title: string;
      summary: string;
      mandatory_level: string;
      authority_name: string;
      authority_url: string;
      estimated_lead_time_days?: number;
    }[];
  };
  logistics?: {
    id: string;
    mode: string;
    label: string;
    origin_port: string;
    destination_port: string;
    transit_days: number;
    reliability_pct: number;
    cost_basis: "quote" | "estimate" | "indicative";
    line_style: "solid" | "dashed" | "dotted";
    total_usd: number;
    range_usd: [number, number];
    transshipment_notes: string;
    disruption_notes: string;
    itemized: { item: string; amount_usd: number; basis: string }[];
  }[];
  cost_profit?: {
    defaults: Record<string, any>;
    calculated: LandedCostResult;
  };
  competitors?: {
    top_suppliers: { country: string; share_pct: number; avg_price_index: number }[];
    hhi_concentration: number;
    origin_share_pct: number;
    origin_price_index: number;
    can_origin_compete_verdict: string;
    distance_km: number;
    source_id: string;
    vintage: string;
  };
  buyers_suppliers?: {
    leads: {
      company: string;
      type: string;
      city: string;
      website: string;
      contact: string;
      verified: boolean;
      source: string;
    }[];
    legal_note: string;
  };
  news?: {
    items: {
      id: string;
      headline: string;
      source: string;
      source_id: string;
      url: string;
      published_date: string;
      country: string;
      iso3: string;
      affected_product: string;
      summary: string;
      business_impact: string;
      impact: "green" | "amber" | "red";
      category: string;
    }[];
    counts: { green: number; amber: number; red: number };
  };
  sources_confidence: {
    confidence: number;
    why_this_score?: CountryDetailPayload["score_bundle"]["why_this_score"];
    sources: {
      source_id: string;
      source_name: string;
      metric: string;
      vintage: string;
      confidence: number;
      url: string;
    }[];
    missing_or_outdated: string[];
    coverage_matrix?: {
      overall_coverage_status: string;
      tariff_coverage_status: string;
      regulation_coverage_status: string;
      stats_coverage_status: string;
      data_classification: string;
      source_freshness?: {
        tariff_last_verified?: string;
        stats_source?: string;
        official_customs_portal?: string;
      };
    };
    live_comtrade_status?: string;
    live_uk_tariff_status?: string;
  };
  cached_at: string;
}

export interface GlobeConfig {
  showBorders: boolean;
  showClouds: boolean;
  showNightLights: boolean;
  showAnalysisGrid: boolean;
  autoRotate: boolean;
  textureTier: "auto" | "8k" | "4k" | "2k";
  solarMode: "utc" | "daylight";
}
