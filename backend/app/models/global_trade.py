from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.models import Base, JSONType, gen_uuid, utcnow


class GlobalProduct(Base):
    __tablename__ = "global_products"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    sector_code: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    sector_name: Mapped[str] = mapped_column(String(120), nullable=False)
    subsector: Mapped[str] = mapped_column(String(120), nullable=False)
    name: Mapped[str] = mapped_column(String(200), index=True, nullable=False)
    synonyms: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    default_hs6: Mapped[str] = mapped_column(String(12), index=True, nullable=False)
    hs_chapter: Mapped[str] = mapped_column(String(4), index=True, nullable=False)
    hs_heading: Mapped[str] = mapped_column(String(8), nullable=False)
    unit: Mapped[str] = mapped_column(String(40), default="Metric Ton", nullable=False)
    indicative_unit_price_usd: Mapped[float] = mapped_column(Float, default=100.0, nullable=False)
    is_ambiguous_term: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    clarification_questions: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    candidate_hs_codes: Mapped[List[Dict[str, Any]]] = mapped_column(JSONType, default=list, nullable=False)
    demand_drivers: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    adjacent_products: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    india_export_advantage: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class HSClassification(Base):
    __tablename__ = "hs_classifications"
    __table_args__ = (
        UniqueConstraint("hs_code", "hs_version", "country_iso3", name="uq_hs_version_country"),
        Index("ix_hs_code_lookup", "hs_code", "country_iso3"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    hs_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    hs_version: Mapped[str] = mapped_column(String(16), default="HS2022", nullable=False)
    level: Mapped[str] = mapped_column(String(24), nullable=False)  # chapter | heading | subheading | national
    country_iso3: Mapped[str] = mapped_column(String(8), default="WLD", index=True, nullable=False)
    parent_code: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    unit_of_quantity: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    keywords: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    ambiguity_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class HSConcordance(Base):
    __tablename__ = "hs_concordances"
    __table_args__ = (
        UniqueConstraint("hs2017_code", "hs2022_code", name="uq_hs2017_hs2022"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    hs2017_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    hs2022_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    relationship_type: Mapped[str] = mapped_column(String(16), default="1:1", nullable=False)  # 1:1 | 1:N | N:1
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class CountryMarketProfile(Base):
    __tablename__ = "country_market_profiles"

    iso3: Mapped[str] = mapped_column(String(8), primary_key=True)
    iso2: Mapped[str] = mapped_column(String(4), index=True, nullable=False)
    num_id: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    flag: Mapped[str] = mapped_column(String(16), default="🌐", nullable=False)
    region: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    customs_territory: Mapped[str] = mapped_column(String(120), nullable=False)
    currency_code: Mapped[str] = mapped_column(String(8), nullable=False)
    trade_bloc: Mapped[str] = mapped_column(String(80), nullable=False)
    major_sea_ports: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    major_air_ports: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    gdp_trillion: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    inflation_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    industry_pct_gdp: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    market_access_score: Mapped[int] = mapped_column(Integer, default=70, nullable=False)
    reg_complexity_score: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    competition_intensity: Mapped[int] = mapped_column(Integer, default=55, nullable=False)
    logistics_score: Mapped[int] = mapped_column(Integer, default=75, nullable=False)
    sea_days_from_india: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    air_days_from_india: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    sea_freight_usd_range: Mapped[List[int]] = mapped_column(JSONType, default=list, nullable=False)
    air_freight_usd_range: Mapped[List[int]] = mapped_column(JSONType, default=list, nullable=False)
    coverage_status: Mapped[str] = mapped_column(String(32), default="partial", nullable=False)
    tariff_coverage_status: Mapped[str] = mapped_column(String(32), default="partial", nullable=False)
    regulation_coverage_status: Mapped[str] = mapped_column(String(32), default="partial", nullable=False)
    stats_coverage_status: Mapped[str] = mapped_column(String(32), default="partial", nullable=False)
    official_customs_portal_name: Mapped[str] = mapped_column(String(160), nullable=False)
    official_customs_portal_url: Mapped[str] = mapped_column(String(255), nullable=False)
    last_verified_at: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class TariffSchedule(Base):
    __tablename__ = "tariff_schedules"
    __table_args__ = (
        Index("ix_tariff_lookup", "destination_iso3", "hs_code", "tariff_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    destination_iso3: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    origin_iso3: Mapped[str] = mapped_column(String(8), default="MFN", index=True, nullable=False)
    hs_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    hs_level: Mapped[str] = mapped_column(String(16), default="subheading", nullable=False)
    tariff_type: Mapped[str] = mapped_column(String(24), nullable=False)  # mfn_applied | preferential | bound
    agreement_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    ad_valorem_rate_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    specific_duty_text: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    quota_rate_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    trq_details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    effective_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    expiry_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    conditions_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    data_classification: Mapped[str] = mapped_column(String(32), default="official_legal_tariff", nullable=False)
    source_authority: Mapped[str] = mapped_column(String(160), nullable=False)
    source_url: Mapped[str] = mapped_column(String(255), nullable=False)
    verification_status: Mapped[str] = mapped_column(String(32), default="verified", nullable=False)
    last_verified_at: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class TariffTaxComponent(Base):
    __tablename__ = "tariff_tax_components"
    __table_args__ = (
        Index("ix_tax_comp_lookup", "destination_iso3", "hs_code"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    destination_iso3: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    hs_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    tax_type: Mapped[str] = mapped_column(String(32), nullable=False)  # vat | gst | igst | sws | aidc | excise | mpf | hmf | surcharge
    tax_name: Mapped[str] = mapped_column(String(120), nullable=False)
    rate_pct: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    fixed_fee_usd: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    calculation_base: Mapped[str] = mapped_column(String(32), default="cif_plus_duty", nullable=False)
    conditions_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_authority: Mapped[str] = mapped_column(String(160), nullable=False)
    source_url: Mapped[str] = mapped_column(String(255), nullable=False)
    last_verified_at: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class TradeRemedyMeasure(Base):
    __tablename__ = "trade_remedy_measures"
    __table_args__ = (
        Index("ix_remedy_lookup", "destination_iso3", "origin_iso3", "hs_code"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    destination_iso3: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    origin_iso3: Mapped[str] = mapped_column(String(8), default="ALL", index=True, nullable=False)
    hs_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    remedy_type: Mapped[str] = mapped_column(String(32), nullable=False)  # anti_dumping | countervailing | safeguard | section_232 | section_301 | trq
    measure_title: Mapped[str] = mapped_column(String(200), nullable=False)
    rate_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rate_display: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="in_force", nullable=False)  # in_force | under_review | expired
    effective_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    expiry_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    legal_notice_ref: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    source_authority: Mapped[str] = mapped_column(String(160), nullable=False)
    source_url: Mapped[str] = mapped_column(String(255), nullable=False)
    last_verified_at: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class TradeAgreement(Base):
    __tablename__ = "trade_agreements"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    code: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    agreement_type: Mapped[str] = mapped_column(String(32), nullable=False)  # FTA | CEPA | ECTA | PTA | DCTS | GSP | Customs Union
    partner_countries: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="in_force", nullable=False)  # in_force | under_negotiation | conditional
    effective_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    official_url: Mapped[str] = mapped_column(String(255), nullable=False)
    coo_authority: Mapped[str] = mapped_column(String(160), nullable=False)
    cumulation_rule: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    exclusion_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class RuleOfOrigin(Base):
    __tablename__ = "rules_of_origin"
    __table_args__ = (
        Index("ix_roo_agreement_hs", "agreement_code", "hs_prefix"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    agreement_code: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    hs_prefix: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    criterion_type: Mapped[str] = mapped_column(String(32), nullable=False)
    rvc_min_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    ctc_requirement: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    product_specific_rule: Mapped[str] = mapped_column(Text, nullable=False)
    required_coo_form: Mapped[str] = mapped_column(String(120), nullable=False)
    operational_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_url: Mapped[str] = mapped_column(String(255), nullable=False)


class RegulatoryRequirement(Base):
    __tablename__ = "regulatory_requirements"
    __table_args__ = (
        Index("ix_reg_dest_hs", "destination_iso3", "hs_prefix", "sector_code"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    destination_iso3: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    origin_iso3: Mapped[str] = mapped_column(String(8), default="ALL", nullable=False)
    hs_prefix: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    sector_code: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    measure_category: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    mandatory_level: Mapped[str] = mapped_column(String(24), default="mandatory", nullable=False)  # mandatory | conditional | voluntary_standard
    authority_name: Mapped[str] = mapped_column(String(160), nullable=False)
    authority_url: Mapped[str] = mapped_column(String(255), nullable=False)
    required_documents: Mapped[List[str]] = mapped_column(JSONType, default=list, nullable=False)
    estimated_lead_time_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    effective_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    last_verified_at: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)


class TradeFlowStatistic(Base):
    __tablename__ = "trade_flow_statistics"
    __table_args__ = (
        Index("ix_flow_stat_lookup", "reporter_iso3", "partner_iso3", "hs_code", "period_year"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    reporter_iso3: Mapped[str] = mapped_column(String(8), index=True, nullable=False)
    partner_iso3: Mapped[str] = mapped_column(String(8), default="WLD", index=True, nullable=False)
    hs_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    period_year: Mapped[int] = mapped_column(Integer, nullable=False)
    flow: Mapped[str] = mapped_column(String(16), default="import", nullable=False)  # import | export
    trade_value_usd: Mapped[float] = mapped_column(Float, nullable=False)
    net_weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    yoy_growth_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    top_partners: Mapped[List[Dict[str, Any]]] = mapped_column(JSONType, default=list, nullable=False)
    source_authority: Mapped[str] = mapped_column(String(160), nullable=False)
    data_classification: Mapped[str] = mapped_column(String(32), default="official_statistical_data", nullable=False)
    source_url: Mapped[str] = mapped_column(String(255), nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class DataSourceRegistry(Base):
    __tablename__ = "data_source_registry"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    source_id: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    authority_tier: Mapped[str] = mapped_column(String(40), nullable=False)
    base_url: Mapped[str] = mapped_column(String(255), nullable=False)
    api_mode: Mapped[str] = mapped_column(String(32), nullable=False)  # public_rest | api_key_optional | api_key_required | reference_registry
    requires_key_env: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    sync_status: Mapped[str] = mapped_column(String(32), default="reference_synced", nullable=False)
    ttl_hours: Mapped[int] = mapped_column(Integer, default=48, nullable=False)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    coverage_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class DataRefreshHistory(Base):
    __tablename__ = "data_refresh_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    source_id: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    scope_key: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)  # ok | partial | skipped_no_key | error
    records_updated: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    conflict_detected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    conflict_detail: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class MarketResearchQuery(Base):
    __tablename__ = "market_research_queries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    direction: Mapped[str] = mapped_column(String(16), default="export", nullable=False)
    origin_iso3: Mapped[str] = mapped_column(String(8), nullable=False)
    destination_iso3: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    product_query: Mapped[str] = mapped_column(String(200), nullable=False)
    resolved_hs_code: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    query_source: Mapped[str] = mapped_column(String(32), default="opportunity_map", nullable=False)
    payload_snapshot: Mapped[Dict[str, Any]] = mapped_column(JSONType, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
