// Generated from the kit's four briefs (packages/pitch-kit/commercial/briefs/make_briefs.py on `main`)
// plus the fields the brief card adds. The wording lives in the `Briefs` namespace of the message files.
// Changing a template is a new version: stored revisions name the version they were written with.
import type { BriefTemplate } from "@/lib/engagements/brief-template-types";

export const BRIEF_TEMPLATES: readonly BriefTemplate[] = [
  {
    key: "brand_study",
    version: 1,
    sections: [
      {
        key: "general",
        fields: [
          { key: "company", kind: "text", lines: 1 },
          { key: "brand_subject", kind: "text", lines: 1, help: true },
          { key: "industry", kind: "text", lines: 1 },
          { key: "markets", kind: "text", lines: 1, help: true },
          { key: "deliverable_language", kind: "single", options: ["spanish", "english", "both"] },
          { key: "filled_by", kind: "text", lines: 1, help: true },
          { key: "needed_by", kind: "text", lines: 1, help: true },
        ]
      },
      {
        key: "decision",
        fields: [
          { key: "decision", kind: "text", lines: 3, help: true },
          { key: "cost_of_error", kind: "text", lines: 2, help: true },
          { key: "result_users", kind: "text", lines: 2, help: true },
          { key: "prior_attempts", kind: "text", lines: 2 },
        ]
      },
      {
        key: "question",
        fields: [
          { key: "decision_moment", kind: "single", options: ["launch", "enter", "defend", "optimize", "innovate", "not_sure"], help: true },
          { key: "business_question", kind: "text", lines: 2, help: true },
          { key: "hypotheses", kind: "text", lines: 3, help: true },
        ]
      },
      {
        key: "scope",
        fields: [
          { key: "study_subject", kind: "single", options: ["my_brand", "brand_vs_competitors", "whole_category"] },
          { key: "competitors", kind: "text", lines: 2, help: true },
          { key: "period", kind: "single", options: ["last_3_months", "last_6_months", "last_12_months", "other"] },
          { key: "key_dates", kind: "text", lines: 2, help: true },
          { key: "conversation_places", kind: "multi", options: ["social", "reviews", "search_ai", "forums", "media"], help: true },
          { key: "confusable_terms", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "existing",
        fields: [
          { key: "uses_listening_tool", kind: "single", options: ["yes", "no"] },
          { key: "listening_tool_gap", kind: "text", lines: 2 },
          { key: "own_data", kind: "text", lines: 2, help: true },
          { key: "prior_studies", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "delivery",
        fields: [
          { key: "study_formats", kind: "multi", options: ["live_presentation", "pdf", "pptx"], help: true },
          { key: "presentation_audience", kind: "multi", options: ["leadership", "marketing", "insights", "agency", "product", "other"] },
          { key: "sensitive_topics", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "internal", internal: true, intro: true,
        fields: [
          { key: "methodology", kind: "text", lines: 1 },
          { key: "research_question", kind: "text", lines: 2 },
          { key: "subject_type", kind: "single", options: ["brand", "category_with_brand", "comparative"] },
          { key: "universe_cuts", kind: "text", lines: 2, help: true, gap: "universe" },
          { key: "closed_period_date", kind: "text", lines: 1, gap: "closed_date" },
          { key: "kept_languages_channels", kind: "text", lines: 1 },
          { key: "exclusions_homonyms", kind: "text", lines: 2, gap: "exclusions" },
          { key: "low_volume_plan", kind: "text", lines: 1, help: true, gap: "low_volume" },
          { key: "owner_delivery_date", kind: "text", lines: 1 },
          { key: "commercial_terms", kind: "single", options: ["paid", "freebie", "undecided"], help: true, gap: "paid_or_free" },
        ]
      },
    ]
  },
  {
    key: "brand_report",
    version: 1,
    sections: [
      {
        key: "general",
        fields: [
          { key: "company", kind: "text", lines: 1 },
          { key: "brand_subject", kind: "text", lines: 1, help: true },
          { key: "industry", kind: "text", lines: 1 },
          { key: "markets", kind: "text", lines: 1, help: true },
          { key: "deliverable_language", kind: "single", options: ["spanish", "english", "both"] },
          { key: "filled_by", kind: "text", lines: 1, help: true },
          { key: "needed_by", kind: "text", lines: 1, help: true },
        ]
      },
      {
        key: "follow",
        fields: [
          { key: "report_type", kind: "single", options: ["brand_monitoring", "brand_and_competition", "campaign_reading"], help: true },
          { key: "recurring_questions", kind: "text", lines: 3, help: true },
          { key: "team_decisions", kind: "text", lines: 2 },
          { key: "report_recipients", kind: "text", lines: 2 },
        ]
      },
      {
        key: "listen", intro: true,
        fields: [
          { key: "factors_to_follow", kind: "text", lines: 4, help: true },
          { key: "report_competitors", kind: "text", lines: 3, help: true },
          { key: "campaigns_to_follow", kind: "text", lines: 2, help: true },
          { key: "report_confusable_terms", kind: "text", lines: 2 },
          { key: "sensitive_watch", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "cadence",
        fields: [
          { key: "cadence", kind: "single", options: ["daily", "weekly", "biweekly", "monthly"], help: true },
          { key: "start_date", kind: "text", lines: 1, help: true },
          { key: "report_formats", kind: "multi", options: ["pdf", "pptx", "executive_summary", "email", "whatsapp", "live_dashboard"], help: true },
          { key: "report_identity", kind: "single", options: ["noisia", "client", "both"] },
          { key: "alert_recipients", kind: "text", lines: 2 },
        ]
      },
      {
        key: "existing",
        fields: [
          { key: "uses_listening_tool", kind: "single", options: ["yes", "no"] },
          { key: "listening_tool_gap", kind: "text", lines: 2 },
          { key: "own_data", kind: "text", lines: 2, help: true },
          { key: "prior_studies", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "internal", internal: true, intro: true,
        fields: [
          { key: "factors_searches", kind: "text", lines: 3, help: true },
          { key: "baseline_period", kind: "text", lines: 1, help: true },
          { key: "period_metrics", kind: "text", lines: 2 },
          { key: "closed_cut_date", kind: "text", lines: 1, gap: "closed_date" },
          { key: "exclusions_homonyms", kind: "text", lines: 2, gap: "exclusions" },
          { key: "owner_first_delivery", kind: "text", lines: 1 },
          { key: "universe_cuts", kind: "text", lines: 2, help: true, gap: "universe" },
          { key: "low_volume_plan", kind: "text", lines: 1, help: true, gap: "low_volume" },
          { key: "commercial_terms", kind: "single", options: ["paid", "freebie", "undecided"], help: true, gap: "paid_or_free" },
        ]
      },
    ]
  },
  {
    key: "political_study",
    version: 1,
    sections: [
      {
        key: "general",
        fields: [
          { key: "client", kind: "text", lines: 1, help: true },
          { key: "actor_or_topic", kind: "text", lines: 1, help: true },
          { key: "territory", kind: "text", lines: 1, help: true },
          { key: "key_date", kind: "text", lines: 1, help: true },
          { key: "deliverable_language", kind: "single", options: ["spanish", "english", "both"] },
          { key: "pol_filled_by", kind: "text", lines: 1, help: true },
        ]
      },
      {
        key: "decision",
        fields: [
          { key: "strategic_decision", kind: "text", lines: 3, help: true },
          { key: "decision_deadline", kind: "text", lines: 1 },
          { key: "pol_result_users", kind: "text", lines: 2, help: true },
          { key: "prior_attempts", kind: "text", lines: 2 },
        ]
      },
      {
        key: "question",
        fields: [
          { key: "needs_to_understand", kind: "multi", options: ["draws_and_repels", "territory_topics", "by_region_segment", "versus_opponents", "initiative_reception", "moment_reading"], help: true },
          { key: "strategic_question", kind: "text", lines: 2, help: true },
          { key: "hypotheses", kind: "text", lines: 3, help: true },
        ]
      },
      {
        key: "scope",
        fields: [
          { key: "opponents", kind: "text", lines: 2, help: true },
          { key: "priority_regions", kind: "text", lines: 2 },
          { key: "period", kind: "single", options: ["last_3_months", "last_6_months", "last_12_months", "other"] },
          { key: "key_moments", kind: "text", lines: 2, help: true },
          { key: "confusable_names", kind: "text", lines: 2, help: true },
          { key: "excluded_topics", kind: "text", lines: 2 },
        ]
      },
      {
        key: "existing",
        fields: [
          { key: "own_polls", kind: "text", lines: 2, help: true },
          { key: "prior_monitoring", kind: "text", lines: 2 },
          { key: "official_accounts", kind: "text", lines: 2 },
        ]
      },
      {
        key: "delivery",
        fields: [
          { key: "study_formats", kind: "multi", options: ["live_presentation", "pdf", "pptx"], help: true },
          { key: "pol_presentation_audience", kind: "multi", options: ["candidate", "campaign_coordination", "communications", "territorial_strategy", "other"] },
          { key: "confidentiality", kind: "single", options: ["core_team", "extended_team", "shareable"] },
        ]
      },
      {
        key: "limits", intro: true,
        fields: [
          { key: "limit_not_vote_intention", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_location", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_messages", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_peaks", kind: "multi", options: ["read_and_agreed"], help: true },
        ]
      },
      {
        key: "internal", internal: true, intro: true,
        fields: [
          { key: "methodology_frame", kind: "text", lines: 2, help: true },
          { key: "research_question", kind: "text", lines: 2 },
          { key: "pol_universe_cuts", kind: "text", lines: 2, help: true, gap: "universe" },
          { key: "closed_period_date", kind: "text", lines: 1, gap: "closed_date" },
          { key: "expected_noise", kind: "text", lines: 2, help: true, gap: "exclusions" },
          { key: "deliverable_terms", kind: "text", lines: 1, help: true },
          { key: "owner_delivery_date", kind: "text", lines: 1 },
          { key: "low_volume_plan", kind: "text", lines: 1, help: true, gap: "low_volume" },
          { key: "commercial_terms", kind: "single", options: ["paid", "freebie", "undecided"], help: true, gap: "paid_or_free" },
        ]
      },
    ]
  },
  {
    key: "political_report",
    version: 1,
    sections: [
      {
        key: "general",
        fields: [
          { key: "client", kind: "text", lines: 1, help: true },
          { key: "actor_or_topic", kind: "text", lines: 1, help: true },
          { key: "territory", kind: "text", lines: 1, help: true },
          { key: "key_date", kind: "text", lines: 1, help: true },
          { key: "deliverable_language", kind: "single", options: ["spanish", "english", "both"] },
          { key: "pol_filled_by", kind: "text", lines: 1, help: true },
        ]
      },
      {
        key: "follow",
        fields: [
          { key: "tracking_type", kind: "single", options: ["election_campaign", "government", "public_initiative", "ongoing_crisis"], help: true },
          { key: "recurring_questions", kind: "text", lines: 3, help: true },
          { key: "team_decisions", kind: "text", lines: 2 },
        ]
      },
      {
        key: "listen_political",
        fields: [
          { key: "actor_accounts", kind: "text", lines: 2 },
          { key: "report_opponents", kind: "text", lines: 3, help: true },
          { key: "agenda_topics", kind: "text", lines: 2, help: true },
          { key: "priority_regions", kind: "text", lines: 2 },
          { key: "sensitive_watch", kind: "text", lines: 2, help: true },
          { key: "report_confusable_names", kind: "text", lines: 1 },
        ]
      },
      {
        key: "cadence_political", intro: true,
        fields: [
          { key: "initial_cadence", kind: "single", options: ["monthly", "biweekly", "weekly", "daily_live"], help: true },
          { key: "follows_campaign_calendar", kind: "single", options: ["rises", "fixed"] },
          { key: "pol_start_date", kind: "text", lines: 1 },
          { key: "pol_report_formats", kind: "multi", options: ["pdf", "pptx", "executive_summary", "whatsapp", "email", "live_dashboard"], help: true },
          { key: "pol_alert_recipients", kind: "text", lines: 2 },
        ]
      },
      {
        key: "existing",
        fields: [
          { key: "report_own_polls", kind: "text", lines: 2, help: true },
          { key: "current_monitoring", kind: "text", lines: 2, help: true },
        ]
      },
      {
        key: "limits", intro: true,
        fields: [
          { key: "limit_not_vote_intention", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_location", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_messages", kind: "multi", options: ["read_and_agreed"], help: true },
          { key: "limit_peaks", kind: "multi", options: ["read_and_agreed"], help: true },
        ]
      },
      {
        key: "internal", internal: true, intro: true,
        fields: [
          { key: "pol_factors_searches", kind: "text", lines: 3, help: true, gap: "universe" },
          { key: "cadence_calendar", kind: "text", lines: 2, help: true },
          { key: "pol_baseline_period", kind: "text", lines: 1, help: true },
          { key: "expected_noise", kind: "text", lines: 2, help: true, gap: "exclusions" },
          { key: "alert_protocol", kind: "text", lines: 2, help: true },
          { key: "owner_first_delivery", kind: "text", lines: 1 },
          { key: "closed_cut_date", kind: "text", lines: 1, gap: "closed_date" },
          { key: "low_volume_plan", kind: "text", lines: 1, help: true, gap: "low_volume" },
          { key: "commercial_terms", kind: "single", options: ["paid", "freebie", "undecided"], help: true, gap: "paid_or_free" },
        ]
      },
    ]
  },
];
