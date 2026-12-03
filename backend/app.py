"""Deterministic insurance claim workflow with LangGraph and Langfuse tracing."""

from __future__ import annotations

from typing import Literal, TypedDict

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from langfuse import get_client, propagate_attributes
from langfuse.langchain import CallbackHandler
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

load_dotenv()

PROJECT_ID = "cmwzymoeb0001lj07f5nfjl41"


class ClaimRequest(BaseModel):
    claim_type: Literal["auto", "home", "health"] = "auto"
    amount: float = Field(default=2400, gt=0, le=100000)
    deductible: float = Field(default=500, ge=0, le=100000)
    policy_active: bool = True
    days_since_incident: int = Field(default=3, ge=0, le=365)
    incident: Literal["collision", "theft", "water_damage", "medical_visit"] = "collision"


class ClaimState(TypedDict, total=False):
    claim: dict
    status: str
    reason: str
    risk_score: int
    payout_estimate: float
    steps: list[str]


ALLOWED_INCIDENTS = {
    "auto": {"collision", "theft"},
    "home": {"theft", "water_damage"},
    "health": {"medical_visit"},
}


def validate_claim(state: ClaimState) -> ClaimState:
    claim = state["claim"]
    steps = ["Validate claim"]
    if claim["incident"] not in ALLOWED_INCIDENTS[claim["claim_type"]]:
        return {
            "status": "declined",
            "reason": "The incident does not match the selected policy type.",
            "steps": steps,
        }
    return {"steps": steps}


def route_after_validation(state: ClaimState) -> str:
    return "finish" if state.get("status") else "policy_check"


def policy_check(state: ClaimState) -> ClaimState:
    claim = state["claim"]
    steps = state["steps"] + ["Check policy"]
    if not claim["policy_active"]:
        return {
            "status": "declined",
            "reason": "The policy is inactive.",
            "steps": steps,
        }
    if claim["days_since_incident"] > 30:
        return {
            "status": "manual_review",
            "reason": "The incident was reported more than 30 days later.",
            "steps": steps,
        }
    return {"steps": steps}


def route_after_policy(state: ClaimState) -> str:
    return "finish" if state.get("status") else "assess_risk"


def assess_risk(state: ClaimState) -> ClaimState:
    claim = state["claim"]
    score = int(claim["amount"] > 5000) + int(claim["amount"] > 15000)
    score += int(claim["incident"] == "theft")
    return {"risk_score": score, "steps": state["steps"] + ["Assess risk"]}


def make_decision(state: ClaimState) -> ClaimState:
    claim = state["claim"]
    payout = max(0, claim["amount"] - claim["deductible"])
    if payout == 0:
        status, reason = "declined", "The claim amount does not exceed the deductible."
    elif state["risk_score"] >= 2:
        status, reason = "manual_review", "The claim meets the manual review threshold."
    else:
        status, reason = "approved", "The claim passed the sample policy checks."
    return {
        "status": status,
        "reason": reason,
        "payout_estimate": payout if status == "approved" else 0,
        "steps": state["steps"] + ["Make decision"],
    }


builder = StateGraph(ClaimState)
builder.add_node("validate_claim", validate_claim)
builder.add_node("policy_check", policy_check)
builder.add_node("assess_risk", assess_risk)
builder.add_node("make_decision", make_decision)
builder.add_edge(START, "validate_claim")
builder.add_conditional_edges("validate_claim", route_after_validation, {"finish": END, "policy_check": "policy_check"})
builder.add_conditional_edges("policy_check", route_after_policy, {"finish": END, "assess_risk": "assess_risk"})
builder.add_edge("assess_risk", "make_decision")
builder.add_edge("make_decision", END)
graph = builder.compile()

app = FastAPI(title="ClaimPath API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "mode": "deterministic", "llm_required": False}


@app.post("/api/claims/evaluate")
def evaluate_claim(claim: ClaimRequest) -> dict:
    """Run one graph invocation and return its Langfuse trace link."""
    payload = claim.model_dump()
    langfuse = get_client()
    with langfuse.start_as_current_observation(
        name="insurance-claim-evaluation", as_type="agent", input=payload
    ) as root:
        with propagate_attributes(tags=["insurance-demo", "langgraph", "no-llm"]):
            trace_id = langfuse.get_current_trace_id()
            result = graph.invoke(
                {"claim": payload, "steps": []},
                config={"callbacks": [CallbackHandler()], "run_name": "insurance-claim-graph"},
            )
            response = {
                "status": result["status"],
                "reason": result["reason"],
                "risk_score": result.get("risk_score"),
                "payout_estimate": result.get("payout_estimate", 0),
                "steps": result["steps"],
                "trace_id": trace_id,
                "trace_url": f"http://localhost:3000/project/{PROJECT_ID}/traces/{trace_id}",
            }
            root.update(output={key: value for key, value in response.items() if key not in {"trace_id", "trace_url"}})
    langfuse.flush()
    return response
