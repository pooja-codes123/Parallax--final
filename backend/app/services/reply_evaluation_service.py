"""Interactive Client Reply Evaluation service (Improvement 1 add-on).

Evaluates a client reply against a specific previously generated clarification
question and its linked decision slot, classifying:
- Evaluation outcome: answered | partially_answered | unanswered | unclear
- Detected issues: incomplete | vague | irrelevant | contradictory
- Clarification workflow status recommendation (keeping unanswered/unclear/partial open)
- Strict scope-update eligibility (Confirmed only)
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Dict, List, Optional, Set, Tuple

from app.domain.models import (
    DecisionSlotDefinition,
    EvidenceSpan,
    QuestionWorkflowStatus,
    RequirementStatus,
    VagueTermMatch,
)


class ReplyEvaluationOutcome(str, Enum):
    ANSWERED = "answered"
    PARTIALLY_ANSWERED = "partially_answered"
    UNANSWERED = "unanswered"
    UNCLEAR = "unclear"


class ReplyIssueType(str, Enum):
    INCOMPLETE = "incomplete"
    VAGUE = "vague"
    IRRELEVANT = "irrelevant"
    CONTRADICTORY = "contradictory"


@dataclass(frozen=True)
class ReplyEvaluationDetails:
    question_id: str
    slot_id: str
    question_text: str
    client_reply: str
    evaluation_outcome: ReplyEvaluationOutcome
    detected_issues: List[ReplyIssueType] = field(default_factory=list)
    issue_details: List[str] = field(default_factory=list)
    addressed_aspects: List[str] = field(default_factory=list)
    missing_aspects: List[str] = field(default_factory=list)
    recommended_workflow_status: QuestionWorkflowStatus = QuestionWorkflowStatus.OPEN
    clarification_status_label: str = "Pending"
    scope_updated: bool = False
    summary: str = ""
    evaluated_at: str = ""
    follow_up_question: Optional[str] = None
    next_action: Optional[str] = None

    def to_dict(self) -> Dict[str, object]:
        return {
            "question_id": self.question_id,
            "slot_id": self.slot_id,
            "question_text": self.question_text,
            "client_reply": self.client_reply,
            "evaluation_outcome": self.evaluation_outcome.value,
            "detected_issues": [issue.value for issue in self.detected_issues],
            "issue_details": list(self.issue_details),
            "addressed_aspects": list(self.addressed_aspects),
            "missing_aspects": list(self.missing_aspects),
            "recommended_workflow_status": self.recommended_workflow_status.value,
            "clarification_status_label": self.clarification_status_label,
            "scope_updated": self.scope_updated,
            "summary": self.summary,
            "evaluated_at": self.evaluated_at,
            "follow_up_question": self.follow_up_question,
            "next_action": self.next_action,
        }


_HEDGING_PATTERN = re.compile(
    r"\b("
    r"not\s+sure|don'?t\s+know|unsure|maybe|probably|possibly|perhaps|"
    r"tbd|to\s+be\s+decided|to\s+be\s+determined|depends|whatever\s+you\s+think|"
    r"up\s+to\s+you|you\s+decide|around|roughly|approximately|something\s+nice|"
    r"we'?ll\s+see|let\s+me\s+check|get\s+back\s+to\s+you|later|eventually"
    r")\b",
    re.IGNORECASE,
)

_FILLER_ONLY_PATTERN = re.compile(
    r"^\s*(thanks|thank\s+you|sounds\s+good|looks\s+good|got\s+it|ok|okay|sure|"
    r"great|cool|will\s+do|talk\s+soon|looking\s+forward(?:\s+to\s+working\s+together)?|"
    r"received|noted|awesome|yes|no)\s*[!.]*\s*$",
    re.IGNORECASE,
)

_CONTRADICTION_MARKERS = re.compile(
    r"\b(actually|instead|changed\s+our\s+mind|no\s+longer|cancel|drop\s+that|"
    r"forget\s+the\s+previous|not\s+needed\s+anymore|contrary\s+to)\b",
    re.IGNORECASE,
)

_STOPWORDS: Set[str] = {
    "what", "which", "when", "where", "who", "whom", "how", "why", "would", "could",
    "should", "will", "does", "do", "are", "is", "the", "a", "an", "and", "or", "for",
    "to", "of", "in", "on", "with", "that", "this", "your", "you", "be", "have", "any",
    "need", "needed", "please", "confirm", "clarify", "website", "site", "project",
    "there", "already", "such", "as", "beyond", "after", "before", "from", "into",
}

_SLOT_KEYWORDS: Dict[str, Set[str]] = {
    "website_purpose": {"website", "store", "e-commerce", "ecommerce", "portfolio", "marketing", "saas", "landing", "brochure", "goal", "sell", "leads", "showcase"},
    "target_audience": {"audience", "customers", "buyers", "b2b", "b2c", "users", "clients", "visitors", "enterprise", "consumers", "action", "signup", "book", "purchase"},
    "page_count": {"page", "pages", "screen", "screens", "view", "views", "template", "templates", "single-page", "one-page", "home", "about", "contact", "services", "sitemap"},
    "design_style": {"design", "style", "visual", "layout", "figma", "reference", "url", "http", "https", "minimal", "dense", "typography", "aesthetic", "look", "mockups"},
    "branding_assets": {"logo", "brand", "branding", "color", "colors", "palette", "font", "fonts", "typography", "guidelines", "kit", "identity", "figma"},
    "mobile_responsiveness": {"mobile", "tablet", "desktop", "responsive", "viewport", "breakpoint", "phone", "ios", "android"},
    "required_features": {"feature", "features", "search", "booking", "login", "account", "accounts", "filter", "filtering", "catalog", "blog", "cms", "dashboard", "portal"},
    "forms_interactions": {"form", "forms", "contact", "quote", "newsletter", "signup", "intake", "booking", "submission", "captcha", "email"},
    "content_responsibility": {"copy", "copywriting", "content", "text", "write", "written", "provide", "supply", "ready", "draft", "handoff", "client"},
    "media_responsibility": {"photo", "photos", "photography", "image", "images", "media", "video", "illustration", "illustrations", "icons", "stock", "assets"},
    "integrations": {"integration", "integrations", "stripe", "paypal", "hubspot", "calendly", "analytics", "mailchimp", "crm", "webhook", "api", "none", "no"},
    "seo_requirements": {"seo", "meta", "metadata", "redirect", "redirects", "301", "sitemap", "schema", "title", "titles", "search"},
    "deadline": {"deadline", "launch", "date", "week", "weeks", "day", "days", "month", "months", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "q1", "q2", "q3", "q4", "timeline", "milestone"},
    "hosting_deployment": {"host", "hosted", "hosting", "vercel", "netlify", "aws", "cloudflare", "webflow", "wordpress", "domain", "dns", "registrar", "ssl", "account", "deploy"},
    "maintenance_support": {"maintenance", "support", "handoff", "retainer", "bug", "post-launch", "monthly", "updates", "backups", "none", "only"},
}


def _extract_meaningful_tokens(text: str) -> Set[str]:
    tokens = set(re.findall(r"[a-z0-9-]{3,}", text.lower()))
    return {t for t in tokens if t not in _STOPWORDS}


def _normalize_question(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def _detect_numeric_or_choice_conflict(
    slot_id: str,
    original_request: str,
    existing_spans: List[EvidenceSpan],
    client_reply: str,
    prior_context_texts: Optional[List[str]] = None,
) -> Optional[str]:
    reply_lower = client_reply.lower()
    prior_texts = [sp.text for sp in existing_spans]
    if original_request:
        prior_texts.append(original_request)
    if prior_context_texts:
        prior_texts.extend(prior_context_texts)
    prior_blob = " ".join(prior_texts).lower()

    if slot_id == "page_count":
        # Treat provisional "at least N pages" / "minimum N pages" from prior partial turn
        # as compatible with a final confirmed count >= N (e.g. "at least 5" -> "6 pages").
        prior_provisional_mins = {
            int(n)
            for n in re.findall(r"\b(?:at\s+least|minimum(?:\s+of)?)\s+(\d+)\s*(?:pages?|screens?|views?)\b", prior_blob)
        }
        prior_firm_nums = {
            int(m.group(1))
            for m in re.finditer(r"(?<!at\sleast\s)(?<!minimum\s)(?<!minimum\sof\s)\b(\d+)\s*(?:pages?|screens?|views?)\b", prior_blob)
        } - prior_provisional_mins
        reply_nums = {int(n) for n in re.findall(r"\b(\d+)\s*(?:pages?|screens?|views?)\b", reply_lower)}
        if prior_firm_nums and reply_nums and prior_firm_nums != reply_nums:
            return (
                f"Reply states {', '.join(str(n) for n in sorted(reply_nums))} page(s), "
                f"conflicting with prior {', '.join(str(n) for n in sorted(prior_firm_nums))}."
            )
        if prior_provisional_mins and reply_nums:
            min_bound = max(prior_provisional_mins)
            if any(n < min_bound for n in reply_nums):
                return (
                    f"Reply states {', '.join(str(n) for n in sorted(reply_nums))} page(s), "
                    f"below the prior minimum of {min_bound}."
                )
        if ("single-page" in prior_blob or "one-page" in prior_blob) and (reply_nums - {1}):
            return "Reply states multiple pages, conflicting with single-page scope."

    if slot_id == "deadline":
        prior_weeks = set(re.findall(r"\b(\d+)\s*(?:weeks?|days?|months?)\b", prior_blob))
        reply_weeks = set(re.findall(r"\b(\d+)\s*(?:weeks?|days?|months?)\b", reply_lower))
        if prior_weeks and reply_weeks and prior_weeks != reply_weeks:
            return "Reply timeline timeframe conflicts with earlier timeline statement."

    if slot_id == "hosting_deployment":
        providers = {"vercel", "netlify", "aws", "cloudflare", "webflow", "wordpress", "godaddy", "bluehost"}
        prior_p = {p for p in providers if re.search(rf"\b{p}\b", prior_blob)}
        reply_p = {p for p in providers if re.search(rf"\b{p}\b", reply_lower)}
        if prior_p and reply_p and prior_p != reply_p:
            return f"Reply names hosting provider ({', '.join(sorted(reply_p))}) conflicting with prior ({', '.join(sorted(prior_p))})."

    if slot_id == "content_responsibility":
        prior_client = bool(re.search(r"\b(we|client|our\s+(?:[a-z-]+\s+)?team|internal\s+team|in-house(?:\s+team)?)\s+will\s+(?:provide|supply|write|handle)\b", prior_blob))
        reply_vendor = bool(re.search(r"\b(you\s+write|you\s+provide|freelancer\s+writes|agency\s+writes|need\s+copywriting)\b", reply_lower))
        prior_vendor = bool(re.search(r"\b(you\s+write|need\s+copywriting)\b", prior_blob))
        reply_client = bool(re.search(r"\b(we|client|our\s+(?:[a-z-]+\s+)?team|internal\s+team|in-house(?:\s+team)?)\s+will\s+(?:provide|supply|write|handle)\b", reply_lower))
        if (prior_client and reply_vendor) or (prior_vendor and reply_client):
            return "Reply reverses previously stated copywriting ownership."

    if existing_spans and _CONTRADICTION_MARKERS.search(client_reply):
        prior_nums = {n for sp in existing_spans for n in re.findall(r"\b\d+\b", sp.text)}
        reply_nums = set(re.findall(r"\b\d+\b", client_reply))
        if prior_nums and reply_nums and prior_nums != reply_nums:
            return "Reply explicitly revises or contradicts a previously stated number."
        for sp in existing_spans:
            if sp.text.lower() in reply_lower and re.search(
                rf"\b(?:no\s+longer|not|instead\s+of|drop)\b[^.?!]*\b{re.escape(sp.text.lower())}\b",
                reply_lower,
            ):
                return f'Reply contradicts prior requirement statement ("{sp.text}").'

    return None


def _evaluate_slot_completeness(
    slot_id: str,
    question_text: str,
    client_reply: str,
    prior_context_texts: Optional[List[str]] = None,
) -> Tuple[List[str], List[str], bool]:
    """Return (addressed_aspects, missing_aspects, current_reply_addressed_new_part)."""
    reply_lower = client_reply.lower()
    prior_lower = " ".join(t for t in (prior_context_texts or []) if t).lower()
    combined_lower = f"{prior_lower} {reply_lower}".strip()
    q_lower = question_text.lower()
    addressed: List[str] = []
    missing: List[str] = []
    newly_addressed = False

    if slot_id == "content_responsibility":
        owner_re = (
            r"\b(we|our\s+(?:[a-z-]+\s+)?team|internal\s+team|in-house(?:\s+team)?|client|you|your\s+(?:[a-z-]+\s+)?team|freelancer|agency|copywriter)\b[^.?!]*"
            r"\b(provide|supply|write|deliver|send|handle|ready|included|not\s+needed)\b"
            r"|\b(copy\s+is\s+ready|copywriting\s+(?:is\s+)?(?:included|not\s+needed|needed))\b"
        )
        timing_re = (
            r"\b(before\s+(?:build|design|kickoff)|already\s+ready|ready\s+now|by\s+[a-z]+\s+\d+|"
            r"by\s+\d{1,2}/\d{1,2}|within\s+\d+\s*(?:days?|weeks?)|next\s+week|on\s+\w+\s+\d+|"
            r"(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}|"
            r"january|february|march|april|may|june|july|august|september|october|november|december)\b"
        )
        has_owner = bool(re.search(owner_re, combined_lower))
        has_timing = bool(re.search(timing_re, combined_lower))
        if re.search(owner_re, reply_lower) or re.search(timing_re, reply_lower):
            newly_addressed = True
        if has_owner:
            addressed.append("Content ownership identified")
        elif "who" in q_lower or not has_timing:
            missing.append("Who will write or supply the copy is still unclear")
        if has_timing:
            addressed.append("Content readiness / handoff timing stated")
        elif "when" in q_lower or "ready" in q_lower:
            missing.append("When the written copy will be ready is not specified")
        return addressed, missing, newly_addressed

    if slot_id == "hosting_deployment":
        host_re = (
            r"\b(vercel|netlify|aws|cloudflare|webflow|wordpress|shopify|godaddy|bluehost|"
            r"recommend|your\s+recommendation|shared\s+hosting|managed\s+hosting|self-host)\b"
        )
        domain_re = (
            r"\b(domain|dns|registrar|account|already\s+own|already\s+have|we\s+own|"
            r"need\s+you\s+to\s+(?:register|set\s+up|buy)|no\s+domain)\b"
        )
        has_host = bool(re.search(host_re, combined_lower))
        has_domain_owner = bool(re.search(domain_re, combined_lower))
        if re.search(host_re, reply_lower) or re.search(domain_re, reply_lower):
            newly_addressed = True
        if has_host:
            addressed.append("Hosting platform preference stated")
        elif "where" in q_lower or "hosted" in q_lower or "hosting platform" in q_lower:
            missing.append("Preferred hosting platform is not stated")
        if has_domain_owner:
            addressed.append("Domain / account ownership addressed")
        elif "domain" in q_lower or "own" in q_lower or "dns" in q_lower:
            missing.append("Domain registrar and hosting account ownership not confirmed")
        return addressed, missing, newly_addressed

    if slot_id == "branding_assets":
        assets_re = r"\b(logo|color|palette|font|typography|brand\s+kit|brand\s+guidelines|style\s+guide|figma|none|no\s+brand)\b"
        scope_re = r"\b(already\s+have|provided|ready|included|need\s+brand|create\s+a\s+logo|branding\s+needed|no\s+branding)\b"
        has_assets = bool(re.search(assets_re, combined_lower))
        has_scope = bool(re.search(scope_re, combined_lower))
        if re.search(assets_re, reply_lower) or re.search(scope_re, reply_lower):
            newly_addressed = True
        if has_assets:
            addressed.append("Brand assets mentioned")
        if has_scope:
            addressed.append("Brand creation vs. client-supplied scope stated")
        elif "styling needed" in q_lower or "or " in q_lower:
            missing.append("Clarify whether brand styling/creation is needed in scope")
        return addressed, missing, newly_addressed

    if slot_id == "website_purpose":
        type_re = r"\b(marketing|brochure|portfolio|e-?commerce|online\s+store|saas|landing\s+page|blog|company\s+website|web\s+app)\b"
        goal_re = r"\b(goal|sell|leads|lead\s+generation|bookings|showcase|convert|signups|subscriptions|inform)\b"
        has_type = bool(re.search(type_re, combined_lower))
        has_goal = bool(re.search(goal_re, combined_lower))
        if re.search(type_re, reply_lower) or re.search(goal_re, reply_lower):
            newly_addressed = True
        if has_type:
            addressed.append("Website type specified")
        if has_goal:
            addressed.append("Primary business goal stated")
        elif "goal" in q_lower and has_type:
            missing.append("Primary website goal / conversion objective not yet stated")
        return addressed, missing, newly_addressed

    if slot_id == "target_audience":
        who_re = r"\b(b2b|b2c|enterprise|small\s+business|consumers|shoppers|clients|students|patients|developers|homeowners|local)\b"
        action_re = r"\b(book|contact|buy|purchase|checkout|sign\s*up|subscribe|request\s+a\s+quote|call|download|register)\b"
        has_who = bool(re.search(who_re, combined_lower))
        has_action = bool(re.search(action_re, combined_lower))
        if re.search(who_re, reply_lower) or re.search(action_re, reply_lower):
            newly_addressed = True
        if has_who:
            addressed.append("Target audience identified")
        elif "who" in q_lower:
            missing.append("Target audience segment not clearly defined")
        if has_action:
            addressed.append("Primary visitor action stated")
        elif "action" in q_lower:
            missing.append("First visitor action / conversion goal is missing")
        return addressed, missing, newly_addressed

    if slot_id == "design_style":
        ref_re = r"(https?://\S+|figma|style\s+guide|brand\s+kit|mockups?|wireframes?)"
        brand_re = r"\b(brand\s+guidelines|logo|colors|fonts|no\s+brand|propose)\b"
        has_ref = bool(re.search(ref_re, combined_lower))
        has_brand_confirm = bool(re.search(brand_re, combined_lower))
        if re.search(ref_re, reply_lower) or re.search(brand_re, reply_lower):
            newly_addressed = True
        if has_ref:
            addressed.append("Visual reference or Figma link provided")
        if has_brand_confirm:
            addressed.append("Brand guideline status addressed")
        elif "brand guidelines" in q_lower and has_ref and not has_brand_confirm:
            missing.append("Confirm whether brand guidelines (logo, colors, fonts) already exist")
        return addressed, missing, newly_addressed

    if slot_id == "page_count":
        provisional_re = r"\b(at\s+least|minimum\s+of|still\s+deciding|still\s+confirming|plus\s+maybe|rough\s+estimate|not\s+final)\b"
        firm_count_re = r"\b(single-page|one-page|\d+\s*(?:pages?|screens?|views?))\b"
        has_count = bool(re.search(firm_count_re, reply_lower))
        is_provisional = bool(re.search(provisional_re, reply_lower))
        if has_count:
            newly_addressed = True
            if is_provisional:
                addressed.append("Provisional page count range mentioned")
                missing.append("Confirm the exact final page count or complete list of pages")
            else:
                addressed.append("Exact page count or page list specified")
        elif is_provisional:
            missing.append("Confirm the exact final page count or complete list of pages")
        return addressed, missing, newly_addressed

    if slot_id == "deadline":
        conditional_re = r"\b(depending\s+on|after\s+(?:board|internal)\s+approval|once\s+(?:copy|assets|budget)\s+is\s+(?:ready|approved)|pending\s+sign-?off)\b"
        firm_date_re = (
            r"\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b"
            r"|\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b"
            r"|\b\d+\s*(?:weeks?|days?|months?)\b"
        )
        has_date = bool(re.search(firm_date_re, reply_lower))
        is_conditional = bool(re.search(conditional_re, reply_lower))
        if has_date and not is_conditional:
            newly_addressed = True
            addressed.append("Target delivery timeframe stated")
        elif is_conditional:
            if has_date:
                addressed.append("Tentative milestone window mentioned")
                newly_addressed = True
            missing.append("Confirm a firm launch date or fixed number of weeks independent of pending approvals")
        return addressed, missing, newly_addressed

    if slot_id == "required_features":
        deferral_re = r"\b(still\s+deciding|still\s+confirming|for\s+phase\s+1\s+only|not\s+sure\s+what\s+else)\b"
        concrete_feat_re = r"\b(search|booking|login|member\s+accounts?|user\s+accounts?|filter(?:ing)?|catalog|blog|cms|dashboard|portal|informational\s+only|no\s+custom)\b"
        if re.search(concrete_feat_re, reply_lower):
            newly_addressed = True
            addressed.append("Launch features named")
        if re.search(deferral_re, reply_lower):
            missing.append("Confirm which interactive features must be included at launch vs. deferred")
        return addressed, missing, newly_addressed

    if slot_id == "integrations":
        provider_re = r"\b(stripe|paypal|upi|razorpay|hubspot|salesforce|calendly|google\s+analytics|ga4|mailchimp|klaviyo|shopify|zapier|no\s+(?:third-party\s+)?integrations?|none\s+needed)\b"
        generic_re = r"\b(payment|payments|crm|analytics|scheduling|newsletter\s+tool|email\s+tool)\b"
        uncertain_re = r"\b(still\s+deciding|still\s+confirming|either\s+\w+\s+or)\b"
        if re.search(provider_re, reply_lower) and not re.search(uncertain_re, reply_lower):
            newly_addressed = True
            addressed.append("Specific integration provider or non-integration scope stated")
        elif re.search(generic_re, reply_lower) or re.search(uncertain_re, reply_lower):
            newly_addressed = True
            addressed.append("Integration category mentioned")
            missing.append("Specify the exact third-party tools/providers or confirm no external integrations are needed")
        return addressed, missing, newly_addressed

    if slot_id == "forms_interactions":
        specific_form_re = r"\b(contact\s+form|quote\s+request|newsletter\s+signup|booking\s+form|intake\s+form|multi-step|no\s+forms?)\b"
        generic_form_re = r"\b(some\s+forms?|a\s+form|forms)\b"
        if re.search(specific_form_re, reply_lower):
            newly_addressed = True
            addressed.append("Specific form types identified")
        elif re.search(generic_form_re, reply_lower):
            newly_addressed = True
            missing.append("Specify which exact forms (e.g., contact, quote, or newsletter signup) are needed")
        return addressed, missing, newly_addressed

    return addressed, missing, newly_addressed


def build_adaptive_follow_up_question(
    slot: DecisionSlotDefinition,
    outcome: ReplyEvaluationOutcome,
    issues: List[ReplyIssueType],
    addressed_aspects: List[str],
    missing_aspects: List[str],
    issue_details: List[str],
    effective_question: str,
    original_request: str,
    asked_questions: Optional[List[str]] = None,
    ai_follow_up_question: Optional[str] = None,
    vague_phrases: Optional[List[str]] = None,
) -> Tuple[Optional[str], str]:
    """Generate a non-repeating, context-aware follow-up question and next action."""
    if outcome == ReplyEvaluationOutcome.ANSWERED and not issues:
        return (
            None,
            f'Confirmed "{slot.requirement_name}" in scope. No further clarification needed.',
        )

    seen_norm = {
        _normalize_question(q)
        for q in [effective_question, *(asked_questions or [])]
        if isinstance(q, str) and q.strip()
    }
    turn_num = max(1, len(seen_norm))
    candidate: Optional[str] = None
    next_action: str

    if outcome == ReplyEvaluationOutcome.PARTIALLY_ANSWERED:
        gap = missing_aspects[0] if missing_aspects else f"the remaining details for {slot.requirement_name}"
        ack_clause = (
            f"Thanks—we noted {addressed_aspects[0].rstrip('.').lower()}."
            if addressed_aspects
            else f"Thanks for the partial update on {slot.requirement_name}."
        )
        gap_lower = gap.lower()
        if "ai two-pass entailment" in gap_lower or "fallback mode" in gap_lower:
            candidate = (
                f"{ack_clause} Evidence is captured in fallback mode; "
                f"is there any final detail or edge case for {slot.requirement_name} before review?"
            )
            next_action = "Evidence captured in fallback mode; enable AI verification or review manually before confirming."
        else:
            if slot.slot_id == "content_responsibility" and ("when" in gap_lower or "ready" in gap_lower):
                candidate = f"{ack_clause} When will the written copy be ready for handoff?"
            elif slot.slot_id == "content_responsibility" and "who" in gap_lower:
                candidate = f"{ack_clause} Who will write or supply the written copy?"
            elif slot.slot_id == "hosting_deployment" and ("domain" in gap_lower or "registrar" in gap_lower):
                candidate = f"{ack_clause} Do you already own the domain name and DNS registrar account?"
            elif slot.slot_id == "hosting_deployment" and ("platform" in gap_lower or "hosting" in gap_lower):
                candidate = f"{ack_clause} Which hosting platform should we deploy the website to?"
            elif slot.slot_id == "target_audience" and ("action" in gap_lower or "conversion" in gap_lower):
                candidate = f"{ack_clause} What primary action should visitors take first on the site?"
            elif slot.slot_id == "target_audience" and "audience" in gap_lower:
                candidate = f"{ack_clause} Who is the main target audience for this website?"
            elif slot.slot_id == "website_purpose" and "goal" in gap_lower:
                candidate = f"{ack_clause} What is the main business goal for the site (e.g., leads, sales, or bookings)?"
            elif slot.slot_id == "design_style" and "brand guidelines" in gap_lower:
                candidate = f"{ack_clause} Do you already have brand guidelines (logo, colors, and fonts) to follow?"
            elif slot.slot_id == "page_count":
                candidate = f"{ack_clause} What is the exact final page count and full list of pages for launch?"
            elif slot.slot_id == "deadline":
                candidate = f"{ack_clause} What firm calendar launch date or fixed number of weeks should we target?"
            elif slot.slot_id == "integrations":
                candidate = f"{ack_clause} Which exact third-party tools or providers need to connect at launch?"
            else:
                clean_gap = gap.rstrip(".")
                candidate = f"{ack_clause} Could you confirm the remaining detail: {clean_gap[0].lower() + clean_gap[1:] if len(clean_gap) > 1 else clean_gap}?"
            next_action = f"Follow up only on remaining detail: {gap}"

    elif ReplyIssueType.CONTRADICTORY in issues:
        detail = issue_details[0].rstrip(".") if issue_details else "earlier statements conflict with your latest reply"
        candidate = (
            f"We noticed a conflict for {slot.requirement_name} ({detail}). "
            "Which exact choice should we confirm as the final requirement?"
        )
        next_action = f"Ask client to resolve conflicting statements for {slot.requirement_name}."

    elif ReplyIssueType.VAGUE in issues:
        vague_hint = (vague_phrases[0] if vague_phrases else "uncertain phrasing")
        if slot.slot_id == "deadline":
            candidate = (
                f'To replace "{vague_hint}", what exact target launch date or fixed number of weeks do you need?'
            )
        elif slot.slot_id == "page_count":
            candidate = (
                f'Instead of "{vague_hint}", how many exact pages do you need and which page names should be included?'
            )
        elif slot.slot_id == "design_style":
            candidate = (
                f'To make "{vague_hint}" actionable, could you share 1–2 reference website URLs or a Figma/style guide link?'
            )
        elif slot.slot_id == "required_features":
            candidate = (
                f'Instead of "{vague_hint}", which exact interactive features (e.g., search, booking, or accounts) are required for launch?'
            )
        else:
            candidate = (
                f'To clarify "{vague_hint}" for {slot.requirement_name}, could you confirm concrete numbers, dates, or deliverables?'
            )
        next_action = f'Request specific, measurable criteria to replace "{vague_hint}".'

    else:
        # Unanswered / irrelevant reply: optionally use AI suggestion if non-duplicate, otherwise concise redirect
        opts_hint = ""
        if slot.suggested_options:
            opts_hint = f" (for example: {' or '.join(slot.suggested_options[:2])})"
        req_snippet = ""
        if original_request:
            short_req = re.sub(r"\s+", " ", original_request.strip())
            if len(short_req) > 90:
                short_req = f"{short_req[:87]}..."
            req_snippet = f' based on your request ("{short_req}")'

        if ai_follow_up_question and _normalize_question(ai_follow_up_question) not in seen_norm:
            candidate = ai_follow_up_question.strip()
        elif not effective_question.lower().startswith("following up"):
            candidate = (
                f"To keep {slot.requirement_name} clear{req_snippet}, "
                f"could you directly confirm {slot.requirement_name.lower()}{opts_hint}?"
            )
        else:
            candidate = (
                f"We still need a direct decision on {slot.requirement_name}{opts_hint}. "
                "Which option should we record?"
            )
        next_action = f"Re-prompt client specifically for {slot.requirement_name}; prior reply did not address the question."

    # Allow verified non-duplicate Gemini follow-up when vague or incomplete if non-repetitive
    if (
        ai_follow_up_question
        and outcome in (ReplyEvaluationOutcome.UNCLEAR,)
        and ReplyIssueType.CONTRADICTORY not in issues
        and len(ai_follow_up_question.strip()) >= 15
        and _normalize_question(ai_follow_up_question) not in seen_norm
    ):
        candidate = ai_follow_up_question.strip()

    # Hard repeated-question avoidance guard
    if candidate and _normalize_question(candidate) in seen_norm:
        fallback_detail = (
            missing_aspects[0]
            if missing_aspects
            else (slot.suggested_options[0] if slot.suggested_options else slot.requirement_name)
        )
        candidate = f"Follow-up #{turn_num} for {slot.requirement_name}: please specify {fallback_detail.rstrip('.')}."
        counter = 1
        while _normalize_question(candidate) in seen_norm:
            counter += 1
            candidate = (
                f"Follow-up #{turn_num + counter} for {slot.requirement_name}: "
                f"please provide a concrete decision on {fallback_detail.rstrip('.')}."
            )

    if candidate and not candidate.endswith("?"):
        candidate = f"{candidate.rstrip('.')}?"

    return candidate, next_action


def evaluate_reply_against_question(
    question_id: str,
    question_text: str,
    slot: DecisionSlotDefinition,
    client_reply: str,
    original_request: str,
    existing_spans: List[EvidenceSpan],
    reply_verified: List[EvidenceSpan],
    reply_vague_terms: List[VagueTermMatch],
    conflicts_with_original: bool,
    resulting_slot_status: RequirementStatus,
    ai_fallback_mode: bool,
    ai_addresses_question: Optional[bool] = None,
    ai_is_complete: Optional[bool] = None,
    ai_addressed_aspects: Optional[List[str]] = None,
    ai_missing_aspects: Optional[List[str]] = None,
    ai_contradiction_reason: Optional[str] = None,
    prior_context_texts: Optional[List[str]] = None,
    asked_questions: Optional[List[str]] = None,
    ai_follow_up_question: Optional[str] = None,
) -> ReplyEvaluationDetails:
    """Deterministically evaluate a client reply against its related clarification question."""
    now = datetime.now(timezone.utc).isoformat()
    trimmed = client_reply.strip()
    effective_question = (question_text or slot.clarification_question or slot.requirement_name).strip()

    if not trimmed:
        follow_up_q, next_act = build_adaptive_follow_up_question(
            slot=slot,
            outcome=ReplyEvaluationOutcome.UNANSWERED,
            issues=[ReplyIssueType.INCOMPLETE],
            addressed_aspects=[],
            missing_aspects=["A concrete client response answering the clarification question is still required."],
            issue_details=["No client reply text was provided for this clarification question."],
            effective_question=effective_question,
            original_request=original_request,
            asked_questions=asked_questions,
            ai_follow_up_question=ai_follow_up_question,
        )
        return ReplyEvaluationDetails(
            question_id=question_id,
            slot_id=slot.slot_id,
            question_text=effective_question,
            client_reply=client_reply,
            evaluation_outcome=ReplyEvaluationOutcome.UNANSWERED,
            detected_issues=[ReplyIssueType.INCOMPLETE],
            issue_details=["No client reply text was provided for this clarification question."],
            addressed_aspects=[],
            missing_aspects=["A concrete client response answering the clarification question is still required."],
            recommended_workflow_status=QuestionWorkflowStatus.OPEN,
            clarification_status_label="Pending",
            scope_updated=False,
            summary="Question remains unanswered and pending clarification.",
            evaluated_at=now,
            follow_up_question=follow_up_q,
            next_action=next_act,
        )

    issues: List[ReplyIssueType] = []
    issue_details: List[str] = []

    # 1. Contradiction detection
    deterministic_conflict = _detect_numeric_or_choice_conflict(
        slot_id=slot.slot_id,
        original_request=original_request,
        existing_spans=existing_spans,
        client_reply=trimmed,
        prior_context_texts=prior_context_texts,
    )
    if conflicts_with_original or deterministic_conflict or ai_contradiction_reason:
        issues.append(ReplyIssueType.CONTRADICTORY)
        issue_details.append(
            ai_contradiction_reason
            or deterministic_conflict
            or "Client reply conflicts with previously stated project evidence."
        )

    # 2. Vague / hedging detection
    hedge_match = _HEDGING_PATTERN.search(trimmed)
    vague_phrases_found: List[str] = [vt.phrase for vt in reply_vague_terms]
    non_vague_reply_spans = [
        sp
        for sp in reply_verified
        if not any(vt.phrase.lower() == sp.text.lower() for vt in reply_vague_terms)
    ]
    if reply_vague_terms:
        phrases = ", ".join(f'"{vt.phrase}"' for vt in reply_vague_terms[:3])
        issues.append(ReplyIssueType.VAGUE)
        issue_details.append(f"Reply uses subjective or vague phrasing ({phrases}) without measurable criteria.")
    elif hedge_match:
        vague_phrases_found.append(hedge_match.group(0))
        issues.append(ReplyIssueType.VAGUE)
        issue_details.append(f'Reply contains non-committal hedging ("{hedge_match.group(0)}") instead of a firm decision.')

    # 3. Completeness / multi-turn cumulative aspect detection
    addressed_aspects, missing_aspects, newly_addressed = _evaluate_slot_completeness(
        slot_id=slot.slot_id,
        question_text=effective_question,
        client_reply=trimmed,
        prior_context_texts=prior_context_texts,
    )

    # 4. Relevance detection against the clarification question and target slot
    q_tokens = _extract_meaningful_tokens(effective_question)
    slot_tokens = _SLOT_KEYWORDS.get(slot.slot_id, set())
    reply_tokens = _extract_meaningful_tokens(trimmed)
    has_topic_overlap = bool(reply_tokens & (q_tokens | slot_tokens)) or newly_addressed
    is_filler = bool(_FILLER_ONLY_PATTERN.match(trimmed))

    # Check if reply clearly talks about a different slot without addressing this slot
    other_slot_hits = [
        other_id
        for other_id, kw in _SLOT_KEYWORDS.items()
        if other_id != slot.slot_id and len(reply_tokens & kw) >= 2
    ]

    is_irrelevant = False
    if ai_addresses_question is False and not non_vague_reply_spans and not newly_addressed:
        is_irrelevant = True
    elif is_filler:
        is_irrelevant = True
    elif not reply_verified and not has_topic_overlap:
        is_irrelevant = True
    elif (
        not non_vague_reply_spans
        and not reply_vague_terms
        and other_slot_hits
        and not newly_addressed
        and (not has_topic_overlap or len(reply_tokens & slot_tokens) == 0)
    ):
        is_irrelevant = True

    if is_irrelevant:
        issues.append(ReplyIssueType.IRRELEVANT)
        issue_details.append(
            f'Reply does not directly address the clarification question for "{slot.requirement_name}".'
        )
        # Do not leak prior partial context as "newly addressed" on an off-topic filler reply
        addressed_aspects = []
        missing_aspects = [f"A direct response addressing {slot.requirement_name} is still required."]

    def _is_already_addressed_by_cumulative(ai_missing_item: str) -> bool:
        if not newly_addressed or missing_aspects or not addressed_aspects:
            return False
        low = ai_missing_item.lower()
        addressed_blob = " ".join(addressed_aspects).lower()
        if "ownership identified" in addressed_blob and any(k in low for k in ("who", "owner", "write", "supply copy")):
            return True
        if "readiness / handoff timing" in addressed_blob and any(k in low for k in ("when", "ready", "timing", "handoff")):
            return True
        if "hosting platform preference stated" in addressed_blob and any(k in low for k in ("platform", "where", "hosted")):
            return True
        if "domain / account ownership" in addressed_blob and any(k in low for k in ("domain", "dns", "registrar")):
            return True
        if "target audience identified" in addressed_blob and "audience" in low:
            return True
        if "primary visitor action stated" in addressed_blob and any(k in low for k in ("action", "conversion")):
            return True
        return False

    if not is_irrelevant:
        if ai_addressed_aspects:
            for item in ai_addressed_aspects:
                if item not in addressed_aspects:
                    addressed_aspects.append(item)
        if ai_missing_aspects:
            for item in ai_missing_aspects:
                # Only keep AI missing aspect if cumulative check did not already resolve it
                if item not in missing_aspects and not _is_already_addressed_by_cumulative(item):
                    missing_aspects.append(item)

    if non_vague_reply_spans and not addressed_aspects and not is_irrelevant:
        addressed_aspects.append(f'Verbatim evidence provided: "{non_vague_reply_spans[0].text}"')

    too_brief_without_evidence = len(trimmed) < 15 and not non_vague_reply_spans and not newly_addressed
    has_missing_parts = bool(missing_aspects) or (ai_is_complete is False and not (newly_addressed and not missing_aspects)) or too_brief_without_evidence

    if not is_irrelevant and has_missing_parts:
        if ReplyIssueType.INCOMPLETE not in issues:
            issues.append(ReplyIssueType.INCOMPLETE)
        if missing_aspects:
            issue_details.append(f"Incomplete response: {missing_aspects[0]}")
        elif too_brief_without_evidence:
            issue_details.append("Reply is too brief to resolve all parts of the clarification question.")

    # Deduplicate issues preserving order
    dedup_issues: List[ReplyIssueType] = []
    for item in issues:
        if item not in dedup_issues:
            dedup_issues.append(item)

    # 5. Determine overall evaluation outcome & workflow status
    scope_updated = False

    if ReplyIssueType.IRRELEVANT in dedup_issues:
        outcome = ReplyEvaluationOutcome.UNANSWERED
        recommended_status = QuestionWorkflowStatus.OPEN
        status_label = "Pending"
        summary = (
            f'Reply did not answer the question for "{slot.requirement_name}". '
            "Question remains pending for further clarification."
        )
    elif ReplyIssueType.CONTRADICTORY in dedup_issues or ReplyIssueType.VAGUE in dedup_issues:
        outcome = ReplyEvaluationOutcome.UNCLEAR
        recommended_status = QuestionWorkflowStatus.OPEN
        status_label = "Pending"
        summary = (
            f'Reply is unclear due to {" and ".join(i.value for i in dedup_issues)} wording. '
            "Requirement cannot be confirmed and question remains open."
        )
    elif ReplyIssueType.INCOMPLETE in dedup_issues:
        outcome = ReplyEvaluationOutcome.PARTIALLY_ANSWERED
        recommended_status = QuestionWorkflowStatus.OPEN
        status_label = "Pending"
        summary = (
            f'Question for "{slot.requirement_name}" was only partially answered. '
            "Follow-up is needed before updating confirmed scope."
        )
    elif resulting_slot_status == RequirementStatus.CONFIRMED:
        scope_updated = True
        outcome = ReplyEvaluationOutcome.ANSWERED
        recommended_status = QuestionWorkflowStatus.ANSWERED
        status_label = "Answered"
        summary = (
            f'Question answered with verified, non-vague evidence. '
            f'"{slot.requirement_name}" is now Confirmed in project scope and brief.'
        )
    elif ai_fallback_mode and non_vague_reply_spans:
        outcome = ReplyEvaluationOutcome.PARTIALLY_ANSWERED
        if ReplyIssueType.INCOMPLETE not in dedup_issues:
            dedup_issues.append(ReplyIssueType.INCOMPLETE)
        if not missing_aspects:
            missing_aspects.append("AI two-pass entailment verification is inactive in fallback mode.")
        issue_details.append(
            "Concrete wording was captured, but backend fallback mode cannot confirm scope without AI verification."
        )
        recommended_status = QuestionWorkflowStatus.OPEN
        status_label = "Pending"
        summary = (
            f'Verbatim reply captured for "{slot.requirement_name}", but AI verification is inactive in fallback mode. '
            "Requirement stays Unclear and out of confirmed scope until verified."
        )
    else:
        outcome = ReplyEvaluationOutcome.UNCLEAR
        if ReplyIssueType.INCOMPLETE not in dedup_issues:
            dedup_issues.append(ReplyIssueType.INCOMPLETE)
        issue_details.append(
            "Reply did not supply verifiable, unambiguous evidence sufficient to confirm the requirement."
        )
        recommended_status = QuestionWorkflowStatus.OPEN
        status_label = "Pending"
        summary = (
            f'Reply for "{slot.requirement_name}" could not be verified as complete confirmation. '
            "Question remains open for clarification."
        )

    follow_up_q, next_act = build_adaptive_follow_up_question(
        slot=slot,
        outcome=outcome,
        issues=dedup_issues,
        addressed_aspects=addressed_aspects,
        missing_aspects=missing_aspects,
        issue_details=issue_details,
        effective_question=effective_question,
        original_request=original_request,
        asked_questions=asked_questions,
        ai_follow_up_question=ai_follow_up_question,
        vague_phrases=vague_phrases_found,
    )

    return ReplyEvaluationDetails(
        question_id=question_id,
        slot_id=slot.slot_id,
        question_text=effective_question,
        client_reply=client_reply,
        evaluation_outcome=outcome,
        detected_issues=dedup_issues,
        issue_details=issue_details,
        addressed_aspects=addressed_aspects,
        missing_aspects=missing_aspects,
        recommended_workflow_status=recommended_status,
        clarification_status_label=status_label,
        scope_updated=scope_updated,
        summary=summary,
        evaluated_at=now,
        follow_up_question=follow_up_q,
        next_action=next_act,
    )
