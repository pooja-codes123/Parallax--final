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


def _detect_numeric_or_choice_conflict(
    slot_id: str,
    original_request: str,
    existing_spans: List[EvidenceSpan],
    client_reply: str,
) -> Optional[str]:
    reply_lower = client_reply.lower()
    prior_texts = [sp.text for sp in existing_spans]
    if original_request:
        prior_texts.append(original_request)
    prior_blob = " ".join(prior_texts).lower()

    if slot_id == "page_count":
        prior_nums = set(re.findall(r"\b(\d+)\s*(?:pages?|screens?|views?)\b", prior_blob))
        reply_nums = set(re.findall(r"\b(\d+)\s*(?:pages?|screens?|views?)\b", reply_lower))
        if prior_nums and reply_nums and prior_nums != reply_nums:
            return f"Reply states {', '.join(sorted(reply_nums))} page(s), conflicting with prior {', '.join(sorted(prior_nums))}."
        if ("single-page" in prior_blob or "one-page" in prior_blob) and reply_nums - {"1"}:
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
        prior_client = bool(re.search(r"\b(we|client)\s+will\s+provide\b", prior_blob))
        reply_vendor = bool(re.search(r"\b(you\s+write|you\s+provide|freelancer\s+writes|agency\s+writes|need\s+copywriting)\b", reply_lower))
        prior_vendor = bool(re.search(r"\b(you\s+write|need\s+copywriting)\b", prior_blob))
        reply_client = bool(re.search(r"\b(we|client)\s+will\s+(?:provide|supply)\b", reply_lower))
        if (prior_client and reply_vendor) or (prior_vendor and reply_client):
            return "Reply reverses previously stated copywriting ownership."

    if existing_spans and _CONTRADICTION_MARKERS.search(client_reply):
        # Check if reply introduces different explicit numbers or negates prior span text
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
) -> Tuple[List[str], List[str]]:
    """Return (addressed_aspects, missing_aspects) for multi-part clarification questions."""
    reply_lower = client_reply.lower()
    q_lower = question_text.lower()
    addressed: List[str] = []
    missing: List[str] = []

    if slot_id == "content_responsibility":
        has_owner = bool(
            re.search(
                r"\b(we|our\s+team|client|you|your\s+team|freelancer|agency|copywriter)\b[^.?!]*"
                r"\b(provide|supply|write|deliver|send|handle|ready|included|not\s+needed)\b",
                reply_lower,
            )
            or re.search(r"\b(copy\s+is\s+ready|copywriting\s+(?:is\s+)?(?:included|not\s+needed|needed))\b", reply_lower)
        )
        has_timing = bool(
            re.search(
                r"\b(before\s+(?:build|design|kickoff)|already\s+ready|ready\s+now|by\s+[a-z]+\s+\d+|"
                r"by\s+\d{1,2}/\d{1,2}|within\s+\d+\s*(?:days?|weeks?)|next\s+week|on\s+\w+\s+\d+|"
                r"january|february|march|april|may|june|july|august|september|october|november|december)\b",
                reply_lower,
            )
        )
        if has_owner:
            addressed.append("Content ownership identified")
        elif "who" in q_lower:
            missing.append("Who will write or supply the copy is still unclear")
        if has_timing:
            addressed.append("Content readiness / handoff timing stated")
        elif "when" in q_lower or "ready" in q_lower:
            missing.append("When the written copy will be ready is not specified")
        return addressed, missing

    if slot_id == "hosting_deployment":
        has_host = bool(
            re.search(
                r"\b(vercel|netlify|aws|cloudflare|webflow|wordpress|shopify|godaddy|bluehost|"
                r"recommend|your\s+recommendation|shared\s+hosting|managed\s+hosting|self-host)\b",
                reply_lower,
            )
        )
        has_domain_owner = bool(
            re.search(
                r"\b(domain|dns|registrar|account|already\s+own|already\s+have|we\s+own|"
                r"need\s+you\s+to\s+(?:register|set\s+up|buy)|no\s+domain)\b",
                reply_lower,
            )
        )
        if has_host:
            addressed.append("Hosting platform preference stated")
        elif "where" in q_lower or "hosted" in q_lower:
            missing.append("Preferred hosting platform is not stated")
        if has_domain_owner:
            addressed.append("Domain / account ownership addressed")
        elif "domain" in q_lower or "own" in q_lower:
            missing.append("Domain registrar and hosting account ownership not confirmed")
        return addressed, missing

    if slot_id == "branding_assets":
        has_assets = bool(
            re.search(r"\b(logo|color|palette|font|typography|brand\s+kit|brand\s+guidelines|style\s+guide|figma|none|no\s+brand)\b", reply_lower)
        )
        has_scope = bool(
            re.search(r"\b(already\s+have|provided|ready|included|need\s+brand|create\s+a\s+logo|branding\s+needed|no\s+branding)\b", reply_lower)
        )
        if has_assets:
            addressed.append("Brand assets mentioned")
        if has_scope:
            addressed.append("Brand creation vs. client-supplied scope stated")
        elif "styling needed" in q_lower or "or " in q_lower:
            missing.append("Clarify whether brand styling/creation is needed in scope")
        return addressed, missing

    if slot_id == "website_purpose":
        has_type = bool(
            re.search(r"\b(marketing|brochure|portfolio|e-?commerce|online\s+store|saas|landing\s+page|blog|company\s+website|web\s+app)\b", reply_lower)
        )
        has_goal = bool(
            re.search(r"\b(goal|sell|leads|lead\s+generation|bookings|showcase|convert|signups|subscriptions|inform)\b", reply_lower)
        )
        if has_type:
            addressed.append("Website type specified")
        if has_goal:
            addressed.append("Primary business goal stated")
        elif "goal" in q_lower and has_type:
            missing.append("Primary website goal / conversion objective not yet stated")
        return addressed, missing

    if slot_id == "target_audience":
        has_who = bool(
            re.search(r"\b(b2b|b2c|enterprise|small\s+business|consumers|shoppers|clients|students|patients|developers|homeowners|local)\b", reply_lower)
        )
        has_action = bool(
            re.search(r"\b(book|contact|buy|purchase|checkout|sign\s*up|subscribe|request\s+a\s+quote|call|download|register)\b", reply_lower)
        )
        if has_who:
            addressed.append("Target audience identified")
        elif "who" in q_lower:
            missing.append("Target audience segment not clearly defined")
        if has_action:
            addressed.append("Primary visitor action stated")
        elif "action" in q_lower:
            missing.append("First visitor action / conversion goal is missing")
        return addressed, missing

    if slot_id == "design_style":
        has_ref = bool(
            re.search(r"(https?://\S+|figma|style\s+guide|brand\s+kit|mockups?|wireframes?)", reply_lower)
        )
        has_brand_confirm = bool(
            re.search(r"\b(brand\s+guidelines|logo|colors|fonts|no\s+brand|propose)\b", reply_lower)
        )
        if has_ref:
            addressed.append("Visual reference or Figma link provided")
        if has_brand_confirm:
            addressed.append("Brand guideline status addressed")
        elif "brand guidelines" in q_lower and has_ref and not has_brand_confirm:
            missing.append("Confirm whether brand guidelines (logo, colors, fonts) already exist")
        return addressed, missing

    return addressed, missing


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
) -> ReplyEvaluationDetails:
    """Deterministically evaluate a client reply against its related clarification question."""
    now = datetime.now(timezone.utc).isoformat()
    trimmed = client_reply.strip()
    effective_question = (question_text or slot.clarification_question or slot.requirement_name).strip()

    if not trimmed:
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
        )

    issues: List[ReplyIssueType] = []
    issue_details: List[str] = []

    # 1. Contradiction detection
    deterministic_conflict = _detect_numeric_or_choice_conflict(
        slot_id=slot.slot_id,
        original_request=original_request,
        existing_spans=existing_spans,
        client_reply=trimmed,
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
        issues.append(ReplyIssueType.VAGUE)
        issue_details.append(f'Reply contains non-committal hedging ("{hedge_match.group(0)}") instead of a firm decision.')

    # 3. Relevance detection against the clarification question and target slot
    q_tokens = _extract_meaningful_tokens(effective_question)
    slot_tokens = _SLOT_KEYWORDS.get(slot.slot_id, set())
    reply_tokens = _extract_meaningful_tokens(trimmed)
    has_topic_overlap = bool(reply_tokens & (q_tokens | slot_tokens))
    is_filler = bool(_FILLER_ONLY_PATTERN.match(trimmed))

    # Check if reply clearly talks about a different slot without addressing this slot
    other_slot_hits = [
        other_id
        for other_id, kw in _SLOT_KEYWORDS.items()
        if other_id != slot.slot_id and len(reply_tokens & kw) >= 2
    ]

    is_irrelevant = False
    if ai_addresses_question is False and not non_vague_reply_spans:
        is_irrelevant = True
    elif is_filler:
        is_irrelevant = True
    elif not reply_verified and not has_topic_overlap:
        is_irrelevant = True
    elif not non_vague_reply_spans and not reply_vague_terms and other_slot_hits and not has_topic_overlap:
        is_irrelevant = True

    if is_irrelevant:
        issues.append(ReplyIssueType.IRRELEVANT)
        issue_details.append(
            f'Reply does not directly address the clarification question for "{slot.requirement_name}".'
        )

    # 4. Completeness / partial answer detection
    addressed_aspects, missing_aspects = _evaluate_slot_completeness(
        slot_id=slot.slot_id,
        question_text=effective_question,
        client_reply=trimmed,
    )
    if ai_addressed_aspects:
        for item in ai_addressed_aspects:
            if item not in addressed_aspects:
                addressed_aspects.append(item)
    if ai_missing_aspects:
        for item in ai_missing_aspects:
            if item not in missing_aspects:
                missing_aspects.append(item)

    if non_vague_reply_spans and not addressed_aspects:
        addressed_aspects.append(f'Verbatim evidence provided: "{non_vague_reply_spans[0].text}"')

    too_brief_without_evidence = len(trimmed) < 15 and not non_vague_reply_spans
    has_missing_parts = bool(missing_aspects) or (ai_is_complete is False) or too_brief_without_evidence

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
        # In conservative fallback mode without AI two-pass verification, concrete text was captured
        # but cannot promote requirement status to Confirmed.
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
    )
